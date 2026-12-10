import { clerkMiddleware } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

// Clerk reads the sign-in on each request. Without Clerk keys this does nothing.
const clerkReady = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY);

export default clerkReady ? clerkMiddleware() : function passThrough() { return NextResponse.next(); };

export const config = {
  matcher: ["/((?!_next|.*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|glb|mp3)).*)", "/(api|trpc)(.*)"],
};
