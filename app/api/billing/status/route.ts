import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { FREE_CASES, billingEnabled, isSubscribed, readBilling } from "@/lib/billing";

export async function GET() {
  if (!billingEnabled) return NextResponse.json({ enabled: false });
  const { userId } = await auth();
  if (!userId) return NextResponse.json({ enabled: true, signedIn: false });
  try {
    const billing = await readBilling(userId);
    return NextResponse.json({
      enabled: true,
      signedIn: true,
      subscribed: await isSubscribed(billing.stripeCustomerId),
      freeLeft: Math.max(0, FREE_CASES - (billing.freeUsed ?? 0)),
      credits: billing.credits ?? 0,
      hasCustomer: Boolean(billing.stripeCustomerId),
    });
  } catch (error) {
    console.error("billing status failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Couldn't load your plan." }, { status: 502 });
  }
}
