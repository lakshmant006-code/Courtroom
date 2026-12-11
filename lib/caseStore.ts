// Each signed-in student's cases, kept in a small Redis database (added from Vercel's Storage tab) so
// they are there on any device. One hash per student: case id -> the saved case as JSON.
// Works with a standard Redis connection (REDIS_URL) or Upstash's web API (URL and token).
import { createClient } from "redis";

const REDIS_URL = process.env.REDIS_URL;
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

export const caseStoreEnabled = Boolean(REDIS_URL || (URL_ && TOKEN));
export const MAX_CASES = 50;
export const MAX_BYTES = 300_000;

type Stored = { at: number; file: { id: string } };

// One connection, reused between requests, and opened again if it has dropped.
function connect() {
  const client = createClient({ url: REDIS_URL, RESP: 2, socket: { connectTimeout: 5000, reconnectStrategy: false } });
  client.on("error", (error) => console.error("case store connection", error instanceof Error ? error.message : error));
  return { client, ready: client.connect() };
}
let link: ReturnType<typeof connect> | null = null;

async function redis(...command: string[]): Promise<unknown> {
  if (REDIS_URL) {
    if (link && !link.client.isOpen) link = null;
    link ??= connect();
    const mine = link;
    try { await mine.ready; } catch (error) { if (link === mine) link = null; throw error; }
    return mine.client.sendCommand(command);
  }
  const res = await fetch(URL_!, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`case store ${res.status}`);
  return ((await res.json()) as { result: unknown }).result;
}

const key = (userId: string) => `cases:${userId}`;

/** Newest first. */
export async function listCases<T extends Stored>(userId: string): Promise<T[]> {
  const flat = ((await redis("HGETALL", key(userId))) ?? []) as string[]; // id, json, id, json...
  const all: T[] = [];
  for (let i = 1; i < flat.length; i += 2) {
    try { all.push(JSON.parse(flat[i]) as T); } catch { /* skip a damaged entry */ }
  }
  return all.sort((a, b) => b.at - a.at);
}

export async function saveCase(userId: string, id: string, json: string) {
  const added = await redis("HSET", key(userId), id, json); // 1 when the case is new
  if (added !== 1 || Number(await redis("HLEN", key(userId))) <= MAX_CASES) return;
  const old = (await listCases(userId)).slice(MAX_CASES).map((c) => c.file.id);
  if (old.length) await redis("HDEL", key(userId), ...old);
}
