// A fictional practice case for the Law case room: what the student reads, argues and is
// graded on. Shared by the case generator, the debate route and the page.

export type CaseFact = { when: string; text: string };
export type CaseDoc = { name: string; summary: string };
export type CaseRule = { name: string; text: string };
export type CaseSource = { name: string; url: string };
/** Places in the 3D scene (scenes/office) where a physical item or photo can sit. */
export const HOTSPOTS = ["desk", "laptop", "filing_cabinet", "whiteboard", "server_rack", "conference_table", "printer", "bookshelf"] as const;
export type Hotspot = (typeof HOTSPOTS)[number];

/** A witness knows only what they personally saw, heard or did. The witness engine sees nothing else. */
export type Witness = {
  id: string;
  name: string;
  role: string;
  /** Whose witness: the student's client, the opposing side, or nobody's. */
  side: "client" | "opposing" | "neutral";
  bio: string;
  demeanor: string;
  /** Which kind of model stands in for them in the courtroom. Older saved cases may not have it. */
  gender?: "woman" | "man";
  /** Their earlier signed statement, first person. Usable to impeach them (Rule 613). */
  statement: string;
  /** First-person things they personally experienced. */
  knows: string[];
  /** Honest beliefs that may be wrong, or their spin on events. */
  believes: string[];
  /** Topics they have no personal knowledge of. */
  doesNotKnow: string[];
  /** Things they are reluctant to admit unless confronted with evidence. */
  hides: string[];
};
export type EvidenceKind = "document" | "contract" | "email" | "photo" | "record" | "object";
export type Evidence = {
  id: string;
  kind: EvidenceKind;
  title: string;
  summary: string;
  /** Full text for writings; for photos and objects, what can be seen. */
  content: string;
  /** Where it sits in the 3D scene, for photos and physical items. */
  spot?: Hotspot;
  /** The witness who can lay the foundation for it (Rule 901). */
  foundation?: string;
};
export type TimelineEvent = { when: string; event: string; sources: string[]; disputed: boolean };
export type Conflict = { topic: string; versions: { witness: string; says: string }[]; evidence: string[] };

export type CaseFile = {
  id: string;
  title: string;
  notice: string;
  jurisdiction: string;
  asOf: string;
  role: string;
  client: string;
  goals: string[];
  facts: CaseFact[];
  documents: CaseDoc[];
  tasks: string[];
  /** The rules and doctrines the case turns on, written once so the debate can run offline. */
  rules: CaseRule[];
  /** The defense's strongest points, so the local defense lawyer stays grounded in the case. */
  defensePoints: string[];
  defenseOpening: string;
  /** Hidden until the student reveals them: the issues the case was built to raise. */
  issues: string[];
  sources: CaseSource[];
  /** Added with the trial: older saved cases may not have these. */
  witnesses?: Witness[];
  evidence?: Evidence[];
  timeline?: TimelineEvent[];
  conflicts?: Conflict[];
  scene?: "office";
};
export type DebateTurn = { who: "you" | "defense"; text: string };
/** Everything that happened in the courtroom, in order, for the replay. */
export type TrialEvent = {
  at: number;
  kind: "argue" | "defense" | "call" | "question" | "answer" | "objection" | "ruling" | "evidence" | "excused" | "verdict";
  who: string;
  text: string;
  witness?: string;
  /** For objections and rulings: the rule relied on and whether it was sustained. */
  rule?: string;
  sustained?: boolean;
  /** Objections: the ground (lib/evidence GroundId). Defense questions: the impropriety the defense planted, if any. */
  ground?: string;
  /** Direct or cross, for questions. */
  exam?: "direct" | "cross";
  /** Evidence events: the exhibit id. */
  exhibit?: string;
  /** Set by the review: a point worth revisiting. */
  flag?: string;
};

export type CaseFeedback = {
  /** The judge's spoken summary from the bench. */
  ruling?: string;
  scores: { area: string; score: number; note: string }[];
  strengths: string[];
  improve: string[];
  missed: string[];
  /** Arguments the student made that were legally wrong, and why. */
  incorrect?: string[];
};

const str = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const list = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v : []).map((x) => str(x, max)).filter(Boolean).slice(0, n);

/** The JSON object in a model reply, or null. */
export function jsonFrom(answer: string): Record<string, unknown> | null {
  const start = answer.indexOf("{"), end = answer.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const v = JSON.parse(answer.slice(start, end + 1));
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Reads a case file the model wrote, keeping only well formed parts. */
export function readCase(raw: Record<string, unknown>, extra: Pick<CaseFile, "id" | "role" | "sources">): CaseFile | null {
  const facts = (Array.isArray(raw.facts) ? raw.facts : [])
    .map((f) => {
      const r = (f ?? {}) as Record<string, unknown>;
      return typeof f === "string" ? { when: "", text: str(f, 400) } : { when: str(r.when ?? r.date, 40), text: str(r.text ?? r.fact, 400) };
    })
    .filter((f) => f.text)
    .slice(0, 16);
  const documents = (Array.isArray(raw.documents) ? raw.documents : [])
    .map((d) => { const r = (d ?? {}) as Record<string, unknown>; return { name: str(r.name ?? r.title, 80), summary: str(r.summary ?? r.text, 400) }; })
    .filter((d) => d.name)
    .slice(0, 8);
  const title = str(raw.title, 100);
  if (!title || facts.length < 2) return null;
  return {
    ...extra,
    title,
    notice: str(raw.notice, 200) || "Fictional case for practice. Not legal advice.",
    jurisdiction: str(raw.jurisdiction, 120),
    asOf: str(raw.asOf ?? raw.as_of_date, 20),
    client: str(raw.client, 300),
    goals: list(raw.goals, 6, 200),
    facts,
    documents,
    tasks: list(raw.tasks, 6, 220),
    rules: (Array.isArray(raw.rules) ? raw.rules : [])
      .map((r) => { const o = (r ?? {}) as Record<string, unknown>; return { name: str(o.name ?? o.title, 100), text: str(o.text ?? o.summary, 500) }; })
      .filter((r) => r.name && r.text)
      .slice(0, 8),
    defensePoints: list(raw.defensePoints ?? raw.defense_points, 8, 300),
    defenseOpening: str(raw.defenseOpening ?? raw.defense_opening, 900),
    issues: list(raw.issues, 10, 200),
    ...readTrial(raw),
  };
}

const ID = (v: unknown, fallback: string) => str(v, 12).replace(/[^A-Za-z0-9_-]/g, "") || fallback;

/** The trial parts of a case: witnesses, evidence, timeline and conflicting accounts. */
function readTrial(raw: Record<string, unknown>): Pick<CaseFile, "witnesses" | "evidence" | "timeline" | "conflicts" | "scene"> {
  const arr = (v: unknown) => (Array.isArray(v) ? v : []).map((x) => (x ?? {}) as Record<string, unknown>);
  const witnesses: Witness[] = arr(raw.witnesses).map((w, i) => ({
    id: ID(w.id, `W${i + 1}`),
    name: str(w.name, 60),
    role: str(w.role, 120),
    side: (["client", "opposing", "neutral"].includes(String(w.side)) ? w.side : "neutral") as Witness["side"],
    bio: str(w.bio, 300),
    demeanor: str(w.demeanor, 200),
    gender: (w.gender === "woman" || w.gender === "man" ? w.gender : undefined) as Witness["gender"],
    statement: str(w.statement, 1200),
    knows: list(w.knows, 10, 260),
    believes: list(w.believes, 4, 220),
    doesNotKnow: list(w.doesNotKnow ?? w.does_not_know, 5, 160),
    hides: list(w.hides, 3, 220),
  })).filter((w) => w.name && w.knows.length).slice(0, 5);
  const ids = new Set(witnesses.map((w) => w.id));
  const kinds = ["document", "contract", "email", "photo", "record", "object"];
  const evidence: Evidence[] = arr(raw.evidence).map((e, i) => {
    const spot = String(e.spot ?? "");
    const foundation = String(e.foundation ?? "");
    return {
      id: ID(e.id, `E${i + 1}`),
      kind: (kinds.includes(String(e.kind)) ? e.kind : "document") as EvidenceKind,
      title: str(e.title ?? e.name, 100),
      summary: str(e.summary, 300),
      content: String(e.content ?? "").replace(/[ \t]+/g, " ").trim().slice(0, 2400),
      ...((HOTSPOTS as readonly string[]).includes(spot) ? { spot: spot as Hotspot } : {}),
      ...(ids.has(foundation) ? { foundation } : {}),
    };
  }).filter((e) => e.title && e.content).slice(0, 9);
  const known = new Set([...ids, ...evidence.map((e) => e.id)]);
  const timeline: TimelineEvent[] = arr(raw.timeline).map((t) => ({
    when: str(t.when, 40),
    event: str(t.event ?? t.text, 300),
    sources: list(t.sources, 6, 12).filter((x) => known.has(x)),
    disputed: Boolean(t.disputed),
  })).filter((t) => t.event).slice(0, 18);
  const conflicts: Conflict[] = arr(raw.conflicts).map((c) => ({
    topic: str(c.topic, 160),
    versions: arr(c.versions).map((v) => ({ witness: str(v.witness, 12), says: str(v.says, 300) })).filter((v) => ids.has(v.witness) && v.says),
    evidence: list(c.evidence, 4, 12).filter((x) => known.has(x)),
  })).filter((c) => c.topic && c.versions.length >= 2).slice(0, 5);
  return witnesses.length ? { witnesses, evidence, timeline, conflicts, scene: "office" } : {};
}

/** What one witness may draw on: their own experience, statement and the items they handled. Nothing else. */
export function witnessBrief(c: CaseFile, w: Witness): string {
  const handled = (c.evidence ?? []).filter((e) => e.foundation === w.id);
  return [
    `You are ${w.name}, ${w.role}. ${w.bio}`,
    `How you speak: ${w.demeanor}`,
    `What you personally saw, heard or did (the only facts you know):\n${w.knows.map((k) => `- ${k}`).join("\n")}`,
    w.believes.length ? `What you believe, which may not be right:\n${w.believes.map((k) => `- ${k}`).join("\n")}` : "",
    w.hides.length ? `What you would rather not admit (admit it only if confronted with evidence or a clear contradiction):\n${w.hides.map((k) => `- ${k}`).join("\n")}` : "",
    w.doesNotKnow.length ? `You have no personal knowledge of: ${w.doesNotKnow.join("; ")}` : "",
    `Your earlier signed statement: "${w.statement}"`,
    handled.length ? `Items you made or handled yourself:\n${handled.map((e) => `- ${e.id} ${e.title}: ${e.summary}`).join("\n")}` : "",
  ].filter(Boolean).join("\n\n");
}

/** A compact version of the case for the debate prompts. */
export function caseBrief(c: CaseFile): string {
  return [
    `CASE: ${c.title} (${c.jurisdiction}${c.asOf ? `, as of ${c.asOf}` : ""})`,
    `Student's role: ${c.role}. Client: ${c.client}`,
    `Goals: ${c.goals.join("; ")}`,
    `Facts:\n${c.facts.map((f) => `- ${f.when ? `${f.when}: ` : ""}${f.text}`).join("\n")}`,
    c.rules.length ? `Rules that apply:\n${c.rules.map((r) => `- ${r.name}: ${r.text}`).join("\n")}` : "",
    c.defensePoints.length ? `Defense's strongest points: ${c.defensePoints.join("; ")}` : "",
    c.documents.length ? `Documents:\n${c.documents.map((d) => `- ${d.name}: ${d.summary}`).join("\n")}` : "",
    (c.witnesses ?? []).length ? `Witnesses:\n${c.witnesses!.map((w) => `- ${w.id} ${w.name} (${w.role}, ${w.side === "client" ? "student's side" : w.side === "opposing" ? "defense side" : "neutral"}). Statement: ${w.statement}`).join("\n")}` : "",
    (c.evidence ?? []).length ? `Evidence:\n${c.evidence!.map((e) => `- ${e.id} ${e.title} (${e.kind}): ${e.summary}`).join("\n")}` : "",
    `Issues the case raises (instructor only): ${c.issues.join("; ")}`,
    `Defense opening position: ${c.defenseOpening}`,
  ].filter(Boolean).join("\n\n");
}

/**
 * Whether a witness is a woman or a man: as the case says, or else from the pronouns the case file
 * uses for them (their bio and demeanor, and sentences that name them). Null when it never says.
 */
export function witnessGender(w: Witness, file: CaseFile): "woman" | "man" | null {
  if (w.gender) return w.gender;
  const count = (text: string) => (text.match(/\b(she|her|hers|herself|ms|mrs)\b/gi)?.length ?? 0) - (text.match(/\b(he|him|his|himself|mr)\b/gi)?.length ?? 0);
  let score = count(`${w.bio} ${w.demeanor}`);
  if (!score) {
    const names = w.name.split(/\s+/).filter((n) => n.length > 2 && !/^(dr|mr|mrs|ms|officer|detective)\.?$/i.test(n));
    const text = [file.client, ...file.facts.map((f) => f.text), ...(file.witnesses ?? []).flatMap((x) => [x.bio, x.statement, ...x.knows]), file.defenseOpening, ...(file.evidence ?? []).map((e) => e.content)].join(". ");
    // "Ms. Raman" settles it; otherwise weigh the sentences that name them
    for (const n of names) {
      if (new RegExp(`\\b(Ms|Mrs)\\.? ${n}\\b`).test(text)) return "woman";
      if (new RegExp(`\\bMr\\.? ${n}\\b`).test(text)) return "man";
    }
    score = text.split(/(?<=[.!?])\s+/).filter((line) => names.some((n) => line.includes(n))).reduce((sum, line) => sum + Math.sign(count(line)), 0);
  }
  return score > 0 ? "woman" : score < 0 ? "man" : null;
}
