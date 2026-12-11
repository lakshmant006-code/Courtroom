import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { clerkEnabled } from "@/lib/billing";
import { MAX_BYTES, caseStoreEnabled, listCases, saveCase } from "@/lib/caseStore";

// A student's own cases. The account always comes from the sign-in, never from the request, so nobody
// can read or write anyone else's. Without sign-in or a database this answers 501 and the page keeps
// cases in the browser only.
async function who(): Promise<{ userId: string } | { stop: NextResponse }> {
  if (!clerkEnabled || !caseStoreEnabled) return { stop: NextResponse.json({ error: "Saved cases aren't set up." }, { status: 501 }) };
  const { userId } = await auth();
  return userId ? { userId } : { stop: NextResponse.json({ error: "Sign in to keep your cases." }, { status: 401 }) };
}

export async function GET() {
  const me = await who();
  if ("stop" in me) return me.stop;
  try {
    return NextResponse.json({ cases: await listCases(me.userId) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("loading cases failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Couldn't load your cases." }, { status: 502 });
  }
}

export async function PUT(request: Request) {
  const me = await who();
  if ("stop" in me) return me.stop;
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BYTES) return NextResponse.json({ error: "That case is too large to save." }, { status: 413 });
  let saved: { at?: unknown; file?: { id?: unknown; title?: unknown }; turns?: unknown; actions?: unknown } | null = null;
  try { saved = JSON.parse(text); } catch { /* handled below */ }
  const id = saved?.file?.id;
  if (typeof id !== "string" || !/^[\w-]{1,64}$/.test(id) || typeof saved?.file?.title !== "string" || typeof saved.at !== "number" || !Array.isArray(saved.turns) || !Array.isArray(saved.actions)) {
    return NextResponse.json({ error: "That isn't a case." }, { status: 400 });
  }
  try {
    await saveCase(me.userId, id, JSON.stringify(saved));
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("saving a case failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Couldn't save the case." }, { status: 502 });
  }
}
