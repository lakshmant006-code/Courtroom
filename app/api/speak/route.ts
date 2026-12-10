import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { billingEnabled } from "@/lib/billing";

// Text to speech for the courtroom through ElevenLabs. The key stays on the server (ELEVENLABS_API_KEY).
// Without a key this answers 501 and the page falls back to the browser's own voices.
const VOICES: Record<string, string> = {
  // James - Husky, Engaging and Bold: opposing counsel
  defense: "EkK5I93UQWFDigLMpZcX",
  // Jessica: the judge
  judge: "cgSgspJ2msm6clMCkdW9",
};

export async function POST(request: Request) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return NextResponse.json({ error: "No ElevenLabs key set." }, { status: 501 });
  // The voices cost money, so only signed-in students get them; others hear the browser's own.
  if (billingEnabled && !(await auth()).userId) return NextResponse.json({ error: "Sign in for voices." }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const voice = typeof body.who === "string" ? VOICES[body.who] : undefined;
  const text = typeof body.text === "string" ? body.text.replace(/\s+/g, " ").trim().slice(0, 1200) : "";
  if (!voice || !text) return NextResponse.json({ error: "Nothing to say." }, { status: 400 });
  try {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_64`, {
      method: "POST",
      headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" },
      body: JSON.stringify({
        text,
        model_id: "eleven_turbo_v2_5",
        voice_settings: body.who === "judge"
          ? { stability: 0.62, similarity_boost: 0.8, style: 0.1, use_speaker_boost: true }
          : { stability: 0.45, similarity_boost: 0.8, style: 0.25, use_speaker_boost: true },
      }),
    });
    if (!res.ok) return NextResponse.json({ error: "The voice service refused the request." }, { status: 502 });
    return new Response(res.body, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=3600" } });
  } catch {
    return NextResponse.json({ error: "The voice service is unreachable." }, { status: 502 });
  }
}
