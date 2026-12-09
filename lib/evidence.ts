// Objections and the Federal Rules of Evidence. The rule text in data/fre.json is the official text
// (public domain, from the Legal Information Institute's copy); rulings quote it, never paraphrase it.
// Grounds that courts treat as part of their control over questioning (compound, argumentative,
// asked and answered, assumes facts) rest on Rule 611(a), which is how they are labelled here.

import fre from "@/lib/data/fre.json";

export type FreRule = { rule: string; title: string; text: string; source: string };
export const FRE: FreRule[] = (fre as { rules: FreRule[] }).rules;
export const freRule = (n: string) => FRE.find((r) => r.rule === n) ?? null;

export type ExamType = "direct" | "cross";
export type GroundId =
  | "leading" | "hearsay" | "speculation" | "relevance" | "prejudice" | "opinion" | "character"
  | "foundation" | "best_evidence" | "scope" | "compound" | "argumentative" | "asked_answered" | "assumes_facts";

export type Ground = {
  id: GroundId;
  label: string;
  rule: string;
  /** The part of the rule that matters, to show under the ruling. */
  clause?: string;
  /** Words a student might say after "Objection". */
  spoken: RegExp;
  /** A definition quoted before the rule, like 801(c) for hearsay. */
  also?: { rule: string; clause: string };
};

export const GROUNDS: Ground[] = [
  { id: "leading", label: "Leading", rule: "611", clause: "(c)", spoken: /\blead(ing)?\b/i },
  { id: "hearsay", label: "Hearsay", rule: "802", spoken: /\bhear ?say\b/i, also: { rule: "801", clause: "(c)" } },
  { id: "speculation", label: "Speculation / no personal knowledge", rule: "602", spoken: /\bspeculat|personal knowledge|lacks? knowledge|calls? for a guess/i },
  { id: "relevance", label: "Relevance", rule: "402", spoken: /\brelevan|immaterial/i },
  { id: "prejudice", label: "Unfair prejudice", rule: "403", spoken: /\bprejudic|inflammatory|misleading|waste of time/i },
  { id: "opinion", label: "Improper opinion / legal conclusion", rule: "701", spoken: /\bopinion|legal conclusion|calls? for a conclusion/i },
  { id: "character", label: "Character evidence", rule: "404", spoken: /\bcharacter|propensity|prior bad act/i },
  { id: "foundation", label: "Lack of foundation", rule: "901", spoken: /\bfoundation|authenticat/i },
  { id: "best_evidence", label: "Best evidence", rule: "1002", spoken: /\bbest evidence|original (document|writing)|document speaks for itself/i },
  { id: "scope", label: "Beyond the scope", rule: "611", clause: "(b)", spoken: /\bscope\b/i },
  { id: "compound", label: "Compound question", rule: "611", clause: "(a)", spoken: /\bcompound\b/i },
  { id: "argumentative", label: "Argumentative", rule: "611", clause: "(a)", spoken: /\bargumentative|badgering|harass/i },
  { id: "asked_answered", label: "Asked and answered", rule: "611", clause: "(a)", spoken: /\basked and answered|already answered/i },
  { id: "assumes_facts", label: "Assumes facts not in evidence", rule: "611", clause: "(a)", spoken: /\bassumes? facts|not in evidence/i },
];
export const ground = (id: string) => GROUNDS.find((g) => g.id === id) ?? null;

/** The ground named in a spoken or typed objection, if any. */
export function groundFromWords(words: string): Ground | null {
  return GROUNDS.find((g) => g.spoken.test(words)) ?? null;
}
/** True when the student is objecting ("Objection", "I object"). */
export const isObjection = (words: string) => /\b(objection|i object)\b/i.test(words);

/** The rule text to quote for a ground: the clause that applies, or the whole rule if it is short. */
function clauseOf(text: string, clause: string): string {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l.startsWith(clause));
  if (start < 0) return text;
  const next = lines.findIndex((l, i) => i > start && /^\([a-z]\)/.test(l));
  return lines.slice(start, next < 0 ? undefined : next).join("\n");
}

export function ruleText(g: Ground): { number: string; title: string; text: string; source: string } | null {
  const r = freRule(g.rule);
  if (!r) return null;
  let text = r.text;
  const def = g.also ? freRule(g.also.rule) : null;
  if (g.clause) {
    text = clauseOf(r.text, g.clause);
  } else if (g.rule === "802" || g.rule === "602" || g.rule === "402" || g.rule === "403" || g.rule === "1002") {
    text = r.text;
  } else {
    text = r.text.split("\n").slice(0, 8).join("\n");
  }
  if (def && g.also) {
    return { number: `Fed. R. Evid. ${def.rule}${g.also.clause}, ${r.rule}`, title: `${def.title}; ${r.title}`, text: `${clauseOf(def.text, g.also.clause)}\n\nRule ${r.rule}. ${text}`, source: r.source };
  }
  return { number: `Fed. R. Evid. ${r.rule}${g.clause ?? ""}`, title: r.title, text, source: r.source };
}

/**
 * A quick read of how likely a question is to draw this objection, from its wording alone (0 to 1).
 * It only screens; the judge decides with the rule text in front of them.
 */
export function screen(id: GroundId, q: string, exam: ExamType, ctx: { asked?: string[] } = {}): number {
  const s = q.trim().toLowerCase();
  switch (id) {
    case "leading":
      if (exam === "cross") return 0;
      return /^(isn'?t it true|isn'?t that|didn'?t you|wasn'?t it|weren'?t you|you (were|did|saw|knew|told|signed|agreed)|so you|wouldn'?t you agree|you('d| would) agree)/.test(s) ||
        /(, (correct|right|isn'?t (it|that))\??|\bcorrect\?|\bright\?)$/.test(s) ? 0.9 : 0.1;
    case "hearsay":
      return /what did (he|she|they|(?!you\b)[a-z]+( [a-z]+)?) (say|tell|write|text|email)|\b(told|tell|said to) you\b|according to (him|her|them)|did (he|she|they|(?!you\b)[a-z]+) (say|tell)|what (was|were) you told|heard from/.test(s) ? 0.8 : 0.05;
    case "speculation":
      return /why do you think (he|she|they|[a-z]+)|what (was|were) (he|she|they) thinking|what would (have|happen)|would (he|she|they) have|\bguess\b|\bimagine\b|what (did|does) (he|she|they) (intend|want|mean)|in (his|her|their) mind/.test(s) ? 0.85 : 0.05;
    case "opinion":
      return /(was|is) (that|it|this) (a )?(breach|fraud|illegal|legal|negligen|valid|enforceable|binding)|did (he|she|they) (breach|violate|defraud)|is (he|she|they) liable|legally|\b(a breach|breach(ed)? (of|the)|fiduciary|negligen\w*|liable|illegal|unlawful|fraudulent)\b/.test(s) ? 0.8 : 0.05;
    case "character":
      return /\b(dishonest|liar|lied before|kind of person|reputation|always (lies|cheats)|history of)\b/.test(s) ? 0.75 : 0.05;
    case "best_evidence":
      return /(tell|read) (us|the court|me) what (the|that) (contract|agreement|email|document|letter|record) (says|said)|what does (the|that) (contract|agreement|document) say/.test(s) ? 0.7 : 0.05;
    case "compound":
      return (s.match(/\?/g)?.length ?? 0) > 1 || /\band (did|were|was|is|do|have) (you|he|she|they)\b/.test(s) ? 0.75 : 0.05;
    case "argumentative":
      return /how can you (possibly|seriously)|you expect (us|the court|this court)|you('re| are) (lying|making that up)|isn'?t it obvious|admit it/.test(s) ? 0.8 : 0.05;
    case "asked_answered": {
      const norm = (t: string) => t.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
      return (ctx.asked ?? []).some((a) => norm(a) === norm(q)) ? 0.85 : 0.05;
    }
    case "assumes_facts":
      return /^(when did you stop|after you (hid|destroyed|deleted|stole)|since you (lied|hid|took))/.test(s) ? 0.75 : 0.05;
    default:
      return 0.15;
  }
}

/** The strongest objection the defense would raise against the student's question, if one is clear. */
export function defenseWouldObject(q: string, exam: ExamType, asked: string[]): Ground | null {
  let best: { g: Ground; p: number } | null = null;
  for (const g of GROUNDS) {
    const p = screen(g.id, q, exam, { asked });
    if (p >= 0.8 && (!best || p > best.p)) best = { g, p };
  }
  return best?.g ?? null;
}
