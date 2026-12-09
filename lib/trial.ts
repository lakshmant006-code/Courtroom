// The trial log: what the witnesses have said so far, the transcript the judge grades,
// and the review flags shown in the performance replay. All computed from the log, no AI.

import type { CaseFile, TrialEvent, Witness } from "@/lib/caseFile";
import { ground, type ExamType } from "@/lib/evidence";

export type QA = { by: "you" | "defense"; q: string; a: string };

/** Each answered question put to this witness, in order. Struck questions have no answer and are left out. */
export function qaFor(log: TrialEvent[], witness: string): QA[] {
  const out: QA[] = [];
  let open: { by: "you" | "defense"; q: string } | null = null;
  for (const e of log) {
    if (e.witness !== witness) continue;
    if (e.kind === "question") open = { by: e.who === "defense" ? "defense" : "you", q: e.text };
    else if (e.kind === "ruling" && e.sustained) open = null;
    else if (e.kind === "answer" && open) { out.push({ ...open, a: e.text }); open = null; }
  }
  return out;
}

/** The exam a side conducts: the side that calls a friendly witness examines on direct, the other side crosses. */
export function examFor(w: Witness, by: "you" | "defense"): ExamType {
  const friendly = by === "you" ? w.side !== "opposing" : w.side === "opposing";
  return friendly ? "direct" : "cross";
}

const nameOf = (file: CaseFile, id?: string) => file.witnesses?.find((w) => w.id === id)?.name ?? id ?? "";

/** The trial as plain text, for the judge's final ruling. */
export function trialText(file: CaseFile, log: TrialEvent[]): string {
  return log.map((e) => {
    switch (e.kind) {
      case "call": return `[${e.who === "you" ? "Student" : "Defense"} calls ${nameOf(file, e.witness)}]`;
      case "question": return `${e.who === "you" ? "STUDENT" : "DEFENSE"} (${e.exam ?? "direct"}): ${e.text}`;
      case "answer": return `${nameOf(file, e.witness).toUpperCase()}: ${e.text}`;
      case "objection": return `${e.who === "you" ? "STUDENT" : "DEFENSE"}: Objection, ${ground(e.ground ?? "")?.label ?? "no ground"}.`;
      case "ruling": return `THE COURT: ${e.text}${e.rule ? ` (${e.rule})` : ""}`;
      case "evidence": return `[${e.who === "you" ? "Student" : "Defense"} shows ${e.text}]`;
      case "excused": return `[${nameOf(file, e.witness)} excused]`;
      default: return "";
    }
  }).filter(Boolean).join("\n");
}

export type Review = { flags: Map<number, string>; missed: string[] };

/**
 * The replay's notes: questions the student should have objected to, objections that failed,
 * the student's own questions that drew a sustained objection, and what was never used.
 */
export function review(file: CaseFile, log: TrialEvent[]): Review {
  const flags = new Map<number, string>();
  for (let i = 0; i < log.length; i++) {
    const e = log[i];
    if (e.kind === "question" && e.who === "defense" && e.ground) {
      const objected = log[i + 1]?.kind === "objection" && log[i + 1].who === "you";
      if (!objected) flags.set(i, `Objectionable (${ground(e.ground)?.label ?? e.ground}). You let it through.`);
    }
    if (e.kind === "ruling") {
      const obj = log[i - 1];
      if (obj?.kind === "objection" && obj.who === "you" && !e.sustained) flags.set(i, "Your objection was overruled. Check the rule quoted.");
      if (obj?.kind === "objection" && obj.who === "defense" && e.sustained) flags.set(i, "Your question was improper. Rephrase it next time.");
    }
  }
  const missed: string[] = [];
  const yours = log.filter((e) => e.who === "you" && (e.kind === "question" || e.kind === "evidence" || e.kind === "argue")).map((e) => e.text.toLowerCase()).join("\n");
  const questioned = new Set(log.filter((e) => e.kind === "question" && e.who === "you").map((e) => e.witness));
  for (const c of file.conflicts ?? []) {
    const who = [...new Set(c.versions.map((v) => v.witness))];
    const asked = who.filter((w) => questioned.has(w));
    if (asked.length < who.length) {
      const left = who.filter((w) => !questioned.has(w)).map((w) => nameOf(file, w)).join(" and ");
      missed.push(`Conflict on ${c.topic}: you never questioned ${left}.`);
    }
  }
  const shown = new Set(log.filter((e) => e.kind === "evidence" && e.who === "you").map((e) => e.exhibit));
  for (const ev of file.evidence ?? []) {
    if (!shown.has(ev.id) && !yours.includes(ev.id.toLowerCase()) && !yours.includes(ev.title.toLowerCase().slice(0, 20))) {
      missed.push(`You never used ${ev.id}, ${ev.title}.`);
    }
  }
  return { flags, missed };
}
