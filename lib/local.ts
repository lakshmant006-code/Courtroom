// The debate runs on a local model through Ollama, so it costs no API credits.
// Only writing the case uses Claude (lib/ai.ts). Set CASE_ROOM_LOCAL_MODEL to use another model.

const HOST = (process.env.OLLAMA_HOST?.trim() || "http://127.0.0.1:11434").replace(/\/$/, "");
export const LOCAL_MODEL = process.env.CASE_ROOM_LOCAL_MODEL?.trim() || "gemma3:latest";

export class LocalModelError extends Error {}

/** One local chat call that answers in JSON (the shape is described in the prompt). Returns the parsed object. */
export async function localJson(opts: { system: string; prompt: string; maxTokens: number; timeoutMs: number }): Promise<Record<string, unknown>> {
  // A small model can loop and be aborted by Ollama: one retry at a higher temperature usually clears it.
  try { return await localJsonOnce(opts, 0); } catch (error) {
    if (error instanceof LocalModelError && /\(500\)|usable answer/.test(error.message)) return localJsonOnce(opts, 1);
    throw error;
  }
}

async function localJsonOnce(opts: { system: string; prompt: string; maxTokens: number; timeoutMs: number }, attempt: number): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(`${HOST}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(opts.timeoutMs),
      body: JSON.stringify({
        model: LOCAL_MODEL,
        stream: false,
        format: "json",
        options: { temperature: attempt ? 0.9 : 0.6, repeat_penalty: 1.15, num_predict: opts.maxTokens, num_ctx: 4096 },
        messages: [{ role: "system", content: opts.system }, { role: "user", content: opts.prompt }],
      }),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") throw new LocalModelError("The local model took too long. Try again, or use a smaller model in CASE_ROOM_LOCAL_MODEL.");
    throw new LocalModelError("Can't reach Ollama on this computer. Start it (open the Ollama app, or run `ollama serve`) and try again.");
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    if (res.status === 404) throw new LocalModelError(`The local model ${LOCAL_MODEL} isn't installed. Run \`ollama pull ${LOCAL_MODEL}\`.`);
    throw new LocalModelError(`The local model failed (${res.status}). ${detail.slice(0, 160)}`);
  }
  const data = (await res.json()) as { message?: { content?: string } };
  try {
    const out = JSON.parse(data.message?.content ?? "");
    if (out && typeof out === "object") return out as Record<string, unknown>;
  } catch { /* fall through */ }
  throw new LocalModelError("The local model didn't return a usable answer. Try again.");
}
