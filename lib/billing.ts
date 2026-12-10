import Stripe from "stripe";
import { NextResponse } from "next/server";
import { auth, clerkClient } from "@clerk/nextjs/server";

export const FREE_CASES = 2;
export const PACK_CASES = 5;

// Sign-in and the paywall switch on only when every key is present. Without them the app runs open.
export const clerkEnabled = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY);
export const billingEnabled = clerkEnabled && Boolean(process.env.STRIPE_SECRET_KEY);

let client: Stripe | null = null;
export function stripe(): Stripe {
  client ??= new Stripe(process.env.STRIPE_SECRET_KEY!);
  return client;
}

/** What we remember about a student, kept in their Clerk private metadata (never visible to the browser). */
export type Billing = { stripeCustomerId?: string; freeUsed?: number; credits?: number; granted?: string[] };

export async function readBilling(userId: string): Promise<Billing> {
  const user = await (await clerkClient()).users.getUser(userId);
  return (user.privateMetadata.billing as Billing | undefined) ?? {};
}

export async function writeBilling(userId: string, patch: Billing) {
  await (await clerkClient()).users.updateUserMetadata(userId, { privateMetadata: { billing: patch } });
}

// Asked of Stripe each time, so cancellations and failed renewals take effect without any syncing.
export async function isSubscribed(customerId: string | undefined): Promise<boolean> {
  if (!customerId) return false;
  const list = await stripe().subscriptions.list({ customer: customerId, status: "all", limit: 10 });
  return list.data.some((s) => s.status === "active" || s.status === "trialing");
}

export async function ensureCustomer(userId: string): Promise<string> {
  const billing = await readBilling(userId);
  if (billing.stripeCustomerId) return billing.stripeCustomerId;
  const user = await (await clerkClient()).users.getUser(userId);
  const customer = await stripe().customers.create(
    { email: user.primaryEmailAddress?.emailAddress, metadata: { clerkUserId: userId } },
    { idempotencyKey: `customer-${userId}` },
  );
  await writeBilling(userId, { stripeCustomerId: customer.id });
  return customer.id;
}

/**
 * Takes one case from the student's allowance before Claude is called.
 * Returns a response to send back if they can't have one, else a way to give it back if writing fails.
 */
export async function reserveCase(): Promise<{ denied: NextResponse } | { refund: () => Promise<void> }> {
  const nothing = { refund: async () => {} };
  if (!billingEnabled) return nothing;
  const { userId } = await auth();
  if (!userId) return { denied: NextResponse.json({ error: "Sign in to generate a case. Your first two are free." }, { status: 401 }) };

  const billing = await readBilling(userId);
  if (await isSubscribed(billing.stripeCustomerId)) return nothing;

  const freeUsed = billing.freeUsed ?? 0;
  if (freeUsed < FREE_CASES) {
    await writeBilling(userId, { freeUsed: freeUsed + 1 });
    return { refund: async () => writeBilling(userId, { freeUsed }) };
  }
  const credits = billing.credits ?? 0;
  if (credits > 0) {
    await writeBilling(userId, { credits: credits - 1 });
    return { refund: async () => writeBilling(userId, { credits: ((await readBilling(userId)).credits ?? 0) + 1 }) };
  }
  return { denied: NextResponse.json({ error: "You've used your free cases. Subscribe for $12 a month with the button at the bottom of the page." }, { status: 402 }) };
}
