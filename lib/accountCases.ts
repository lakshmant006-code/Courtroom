"use client";

// The browser's side of saved cases: fetch the signed-in student's list, and send changes back a
// moment after they stop, so typing a note doesn't save on every key.
type Case = { at: number; file: { id: string } };

const waiting = new Map<string, { timer: number; body: string }>();
let off = false; // true once the server says saving isn't set up

async function send(id: string, leaving = false) {
  const job = waiting.get(id);
  if (!job) return;
  window.clearTimeout(job.timer);
  waiting.delete(id);
  const res = await fetch("/api/cases", { method: "PUT", headers: { "Content-Type": "application/json" }, body: job.body, keepalive: leaving && job.body.length < 60_000 }).catch(() => null);
  if (res?.status === 501) off = true;
}

export function keepCase(saved: Case) {
  if (off) return;
  const id = saved.file.id;
  window.clearTimeout(waiting.get(id)?.timer);
  waiting.set(id, { body: JSON.stringify(saved), timer: window.setTimeout(() => void send(id), 2500) });
}

/** Sends anything still waiting, for when the page is being closed or hidden. */
export function flushCases() {
  for (const id of [...waiting.keys()]) void send(id, true);
}

/** The account's cases; empty when signed out; null if they couldn't be fetched just now. */
export async function accountCases<T extends Case>(): Promise<T[] | null> {
  const res = await fetch("/api/cases", { cache: "no-store" }).catch(() => null);
  if (res?.status === 501) { off = true; return []; }
  if (res?.status === 401) return [];
  if (!res?.ok) return null;
  return ((await res.json()) as { cases: T[] }).cases;
}

/** One list from the browser's cases and the account's: the newer copy of each wins. */
export function mergeCases<T extends Case>(...lists: T[][]): T[] {
  const byId = new Map<string, T>();
  for (const c of lists.flat()) if (!byId.has(c.file.id) || byId.get(c.file.id)!.at < c.at) byId.set(c.file.id, c);
  return [...byId.values()].sort((a, b) => b.at - a.at);
}
