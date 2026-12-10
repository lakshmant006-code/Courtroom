// The people in the courtroom (defense lawyer, witnesses, judge) answer through Claude's small, fast
// model, so a conversation works anywhere the site runs. Set CASE_ROOM_TALK_MODEL to use another.
import Anthropic from "@anthropic-ai/sdk";
import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { credentialsHint } from "@/lib/ai";
import { billingEnabled } from "@/lib/billing";

const client = new Anthropic();
export const TALK_MODEL = process.env.CASE_ROOM_TALK_MODEL?.trim() || "claude-haiku-5-5";

export class TalkError extends Error {}

/** Each reply costs money, so on the live site only signed-in students can talk. */
export async function signedOut(): Promise<NextResponse | null> {
  if (!billingEnabled || (await auth()).userId) return null;
  return NextResponse.json({ error: "Sign in to talk to the court." }, { status: 401 });
}

/** One reply as JSON (the shape is described in the prompt). Returns the parsed object. */
export async function talkJson(opts: { system: string; prompt: string; maxTokens: number; timeoutMs: number }): Promise<Record<string, unknown>> {
  let text: string;
  try {
    const response = await client.messages.create(
      {
        model: TALK_MODEL,
        // room for the model's thinking as well as the reply itself
        max_tokens: opts.maxTokens + 2000,
        output_config: { effort: "low" },
        system: opts.system,
        messages: [{ role: "user", content: opts.prompt }],
      },
      { timeout: opts.timeoutMs },
    );
    if (response.stop_reason === "refusal") throw new TalkError("They wouldn't answer that. Try asking another way.");
    text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
  } catch (error) {
    if (error instanceof TalkError) throw error;
    console.error("talk failed", error);
    throw new TalkError(credentialsHint(error) ?? "Couldn't get an answer just now. Try again.");
  }
  try {
    const out = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    if (out && typeof out === "object") return out as Record<string, unknown>;
  } catch { /* fall through */ }
  throw new TalkError("The answer came back garbled. Try again.");
}
