import Anthropic from "@anthropic-ai/sdk";

// One Claude call for the case room. Credentials come from ANTHROPIC_API_KEY or `ant auth login`.
const client = new Anthropic();
export const MODEL = process.env.CASE_ROOM_MODEL?.trim() || "claude-opus-5-5";

export async function complete({ system, prompt, maxTokens, timeoutMs }: { system: string; prompt: string; maxTokens: number; timeoutMs: number }): Promise<string> {
  // Streamed, because a full trial case is long and a single blocking request can time out.
  const response = await client.beta.messages.stream(
    {
      model: MODEL,
      max_tokens: maxTokens,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system,
      messages: [{ role: "user", content: prompt }],
    },
    { timeout: timeoutMs },
  ).finalMessage();
  if (response.stop_reason === "refusal") throw new Error("The model declined this request.");
  return response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
}

/** A clear message when the server has no Claude sign-in, else null. */
export function credentialsHint(error: unknown): string | null {
  const text = error instanceof Error ? `${error.name} ${error.message}` : "";
  if (/credit balance/i.test(text)) return "The Claude account behind this key has no API credits. Add credits under Plans & Billing at platform.claude.com, then try again.";
  if (/authentication method|api.?key|401/i.test(text)) return "The server has no working Claude sign-in. Locally, run `ant auth login` or put ANTHROPIC_API_KEY in case-room/.env.local and restart. On Vercel, add ANTHROPIC_API_KEY under Project Settings, Environment Variables, then redeploy.";
  return null;
}
