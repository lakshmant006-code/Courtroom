import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { PACK_CASES, billingEnabled, readBilling, stripe, writeBilling } from "@/lib/billing";

// Stripe tells us here what happened to money. Subscription access is read live from Stripe,
// so this mainly grants case packs and takes them back on refunds and disputes.
export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!billingEnabled || !secret) return NextResponse.json({ error: "Webhook isn't set up." }, { status: 501 });

  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(await request.text(), request.headers.get("stripe-signature") ?? "", secret);
  } catch {
    return NextResponse.json({ error: "Bad signature." }, { status: 400 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        await grantPack(event.data.object);
        break;
      case "charge.refunded":
        if (event.data.object.refunded) await revokePack(event.data.object);
        break;
      case "charge.dispute.created":
        await onRisk(idOf(event.data.object.charge));
        break;
      case "radar.early_fraud_warning.created":
        await onRisk(idOf(event.data.object.charge));
        break;
      case "checkout.session.async_payment_failed":
      case "invoice.payment_failed":
        // Nothing was granted, and a past-due subscription already fails the live check.
        console.warn("payment failed", event.id);
        break;
    }
  } catch (error) {
    // A 500 makes Stripe retry later.
    console.error("webhook failed", event.type, error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Try again." }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}

const idOf = (value: string | { id: string } | null | undefined) => (typeof value === "string" ? value : value?.id);

async function grantPack(session: Stripe.Checkout.Session) {
  const userId = session.client_reference_id;
  if (!userId || session.mode !== "payment" || session.payment_status === "unpaid") return;
  const billing = await readBilling(userId);
  const granted = billing.granted ?? [];
  if (granted.includes(session.id)) return; // Stripe can send the same event twice.
  await writeBilling(userId, { credits: (billing.credits ?? 0) + PACK_CASES, granted: [...granted, session.id].slice(-30) });
}

async function revokePack(charge: Stripe.Charge) {
  const paymentIntent = idOf(charge.payment_intent);
  if (!paymentIntent) return;
  const [session] = (await stripe().checkout.sessions.list({ payment_intent: paymentIntent, limit: 1 })).data;
  const userId = session?.client_reference_id;
  if (!session || !userId || session.mode !== "payment") return;
  const billing = await readBilling(userId);
  if (!billing.granted?.includes(session.id) || billing.granted.includes(`revoked:${session.id}`)) return;
  await writeBilling(userId, {
    credits: Math.max(0, (billing.credits ?? 0) - PACK_CASES),
    granted: [...billing.granted, `revoked:${session.id}`].slice(-30),
  });
}

// A dispute or fraud warning: take back any pack, and stop the customer's subscriptions.
async function onRisk(chargeId: string | undefined) {
  if (!chargeId) return;
  const charge = await stripe().charges.retrieve(chargeId);
  await revokePack(charge);
  const customer = idOf(charge.customer);
  if (!customer) return;
  const subs = await stripe().subscriptions.list({ customer, limit: 10 });
  for (const sub of subs.data) await stripe().subscriptions.cancel(sub.id);
}
