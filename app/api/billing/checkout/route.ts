import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { billingEnabled, ensureCustomer, isSubscribed, stripe } from "@/lib/billing";

// Sends the student to Stripe's hosted Checkout page. Prices come from the server, never from the browser.
export async function POST(request: Request) {
  if (!billingEnabled) return NextResponse.json({ error: "Payments aren't set up yet." }, { status: 501 });
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const pack = body.plan === "pack";
  const price = pack ? process.env.STRIPE_PRICE_PACK : process.env.STRIPE_PRICE_MONTHLY;
  if (!price) return NextResponse.json({ error: "That plan isn't set up yet." }, { status: 501 });

  try {
    const customer = await ensureCustomer(userId);
    if (!pack && (await isSubscribed(customer))) return NextResponse.json({ error: "You're already subscribed." }, { status: 409 });
    const origin = new URL(request.url).origin;
    const session = await stripe().checkout.sessions.create({
      mode: pack ? "payment" : "subscription",
      customer,
      client_reference_id: userId,
      line_items: [{ price, quantity: 1 }],
      allow_promotion_codes: true,
      integration_identifier: "caseroom_qvmzkhrt",
      success_url: `${origin}/?checkout=success`,
      cancel_url: `${origin}/?checkout=cancelled`,
    });
    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("checkout failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Couldn't open checkout. Please try again." }, { status: 502 });
  }
}
