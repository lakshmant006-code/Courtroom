import { NextResponse } from "next/server";
import { WRITING_STYLE, tidyDashes } from "@/lib/writingStyle";
import { complete, credentialsHint } from "@/lib/ai";
import { CASE_BLUEPRINTS, CASE_DIFFICULTY, REGISTRY_RULES, pickSources, sourcesBlock } from "@/lib/lawSources";
import { HOTSPOTS, jsonFrom, readCase } from "@/lib/caseFile";
import { reserveCase } from "@/lib/billing";

export const maxDuration = 300;

// Writes a fictional practice case from one of the registry's case blueprints (ported from QuizAI).
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const blueprint = CASE_BLUEPRINTS.find((b) => b.id === body.blueprintId) ?? null;
  const custom = typeof body.custom === "string" ? body.custom.replace(/\s+/g, " ").trim().slice(0, 400) : "";
  if (!blueprint && custom.length < 4) return NextResponse.json({ error: "Pick a kind of case, or describe one." }, { status: 400 });
  const difficulty = typeof body.difficulty === "string" && body.difficulty in CASE_DIFFICULTY ? body.difficulty : "intermediate";
  const state = typeof body.state === "string" ? body.state.replace(/[^A-Za-z .]/g, "").slice(0, 30) || "California" : "California";
  const role = typeof body.role === "string" ? body.role.replace(/\s+/g, " ").trim().slice(0, 60) || "Counsel for the plaintiff" : "Counsel for the plaintiff";
  const criminal = blueprint ? blueprint.category === "Criminal" : /\b(criminal|charged|arrest|prosecut|felony|misdemeanor|indict)/i.test(custom);
  const today = new Date().toISOString().slice(0, 10);
  const topic = blueprint ? `${blueprint.title}: ${blueprint.issues.join(", ")}` : custom;
  const sources = pickSources("law", topic, 4);

  const system =
    "You write fictional practice cases for law students, like a law school simulation. The student argues against an opposing lawyer played by the AI (in the JSON, defensePoints and defenseOpening always mean the opposing lawyer's side, whoever that is). " +
    (criminal ? "This is a criminal case: name the charges and their elements, the burden of proof beyond a reasonable doubt, and the constitutional or evidentiary questions that matter. Prosecution and defense each get real arguments. Avoid graphic detail. " : "") +
    "Build a realistic, balanced fact pattern: material and immaterial facts, a few gaps the student must notice, conflicting goals, and enough for both sides to argue. " +
    "Use only fictional people and companies. The case is also tried: build witnesses whose accounts genuinely conflict, and evidence that can confirm or undercut them. " +
    "Each witness may know only what they personally saw, heard or did; keep every witness's knowledge consistent with the facts, the timeline and the evidence, except where the conflicts say they differ." +
    REGISTRY_RULES + WRITING_STYLE;
  const prompt =
    `Make a case.\nKind of case: ${topic}\n` +
    (custom && blueprint ? `The student's own angle: ${custom}\n` : "") +
    `Difficulty: ${difficulty} (${CASE_DIFFICULTY[difficulty]})\nJurisdiction: ${state}, with any federal law that applies.\nAs of: ${today}\nThe student plays: ${role}. The AI plays the ${role.toLowerCase().includes("prosecutor") ? "defense lawyer" : criminal ? "prosecutor" : "defense lawyer"}.\n\n` +
    `Reply with JSON only: {"title": "short fictional matter name, like Ridgeway Labs v. Calder Supply", "notice": "one line saying it is fictional and educational", ` +
    `"jurisdiction": "state and court", "asOf": "${today}", "client": "who the student represents and what they want, 1 or 2 sentences", "goals": ["legal and business goals, 2 to 4"], ` +
    `"facts": [{"when": "date or stage", "text": "one fact, 1 or 2 sentences"}] (8 to 12, in order), "documents": [{"name": "exhibit name", "summary": "what it says, 1 or 2 sentences"}] (3 to 5), ` +
    `"tasks": ["what the student must do in the debate, 3 to 5"], ` +
    `"rules": [{"name": "rule or doctrine, in general terms", "text": "what it says and how it cuts in this case, 1 to 3 sentences"}] (4 to 7, the rules both sides will need, since the debate runs offline from this file), ` +
    `"defensePoints": ["the defense's strongest arguments and the facts they rely on, 5 to 7, each one sentence"], "defenseOpening": "the defense lawyer's opening position, 4 to 6 sentences, firm and specific", ` +
    `"issues": ["the legal issues the case is built to raise, 4 to 8, instructor only"], ` +
    TRIAL_SHAPE + "}." +
    (sources.length ? `\n\n${sourcesBlock(sources)}\nUse these only as background on where the law lives; do not cite cases or sections you are not sure exist.` : "");

  const allowance = await reserveCase();
  if ("denied" in allowance) return allowance.denied;

  try {
    const answer = tidyDashes(await complete({ system, prompt, maxTokens: 32000, timeoutMs: 280_000 }));
    const raw = jsonFrom(answer);
    const file = raw ? readCase(raw, { id: crypto.randomUUID(), role, sources: sources.map((s) => ({ name: s.name, url: s.url })) }) : null;
    if (!file) await allowance.refund();
    if (!file) return NextResponse.json({ error: "The AI didn't return a usable case. Try again." }, { status: 502 });
    return NextResponse.json({ case: file });
  } catch (error) {
    console.error("case generate failed", error);
    await allowance.refund().catch(() => {});
    return NextResponse.json({ error: credentialsHint(error) ?? "Couldn't write the case right now. Please try again." }, { status: 502 });
  }
}

// The trial half of the case: who testifies, what they know, the exhibits and where accounts collide.
const TRIAL_SHAPE =
  `"witnesses": [{"id": "W1", "name": "fictional full name", "role": "who they are in the story", "gender": "woman | man", "side": "client | opposing | neutral", ` +
  `"bio": "1 sentence", "demeanor": "how they talk on the stand, 1 sentence", "statement": "their earlier signed statement in first person, 3 to 5 sentences, which may differ from what they say on the stand", ` +
  `"knows": ["first-person things they personally saw, heard or did, with dates, 5 to 8"], "believes": ["honest beliefs or spin that may be wrong, 1 to 3"], ` +
  `"doesNotKnow": ["topics they have no personal knowledge of, 2 to 4"], "hides": ["what they would rather not admit unless confronted, 0 to 2"]}] ` +
  `(3 or 4 witnesses: at least one for each side and ideally one neutral; the student's client side is "client"), ` +
  `"evidence": [{"id": "E1", "kind": "document | contract | email | photo | record | object", "title": "exhibit name", "summary": "what it shows, 1 sentence", ` +
  `"content": "the full text for a document, contract (numbered clauses), email (with From, To, Date, Subject lines) or record; for a photo or object, exactly what can be seen", ` +
  `"spot": "for a photo or physical item only, where it is found, one of: ${HOTSPOTS.join(", ")}", "foundation": "id of the witness who can authenticate it"}] ` +
  `(5 to 7, mixing writings with at least 2 photos or objects; contents under 180 words each), ` +
  `"timeline": [{"when": "date or time", "event": "what happened", "sources": ["witness and evidence ids that show it"], "disputed": true or false}] (8 to 12, in order), ` +
  `"conflicts": [{"topic": "what the witnesses disagree about", "versions": [{"witness": "W1", "says": "their account"}, {"witness": "W2", "says": "the other account"}], ` +
  `"evidence": ["evidence ids that help resolve it"]}] (2 or 3; each must match those witnesses' knows or statement)`;
