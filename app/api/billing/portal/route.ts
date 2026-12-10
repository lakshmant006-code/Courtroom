import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { billingEnabled, readBilling, stripe } from "@/lib/billing";

// Stripe's customer portal: change card, see invoices, cancel.
export async function POST(request: Request) {
  if (!billingEnabled) return NextResponse.json({ error: "Payments aren't set up yet." }, { status: 501 });
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  try {
    const { stripeCustomerId } = await readBilling(userId);
    if (!stripeCustomerId) return NextResponse.json({ error: "You haven't bought anything yet." }, { status: 404 });
    const session = await stripe().billingPortal.sessions.create({ customer: stripeCustomerId, return_url: new URL(request.url).origin });
    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("portal failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Couldn't open your plan settings." }, { status: 502 });
  }
}
