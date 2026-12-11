"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import type { CaseFeedback, CaseFile, DebateTurn, Evidence, TrialEvent, Witness } from "@/lib/caseFile";
import { witnessGender } from "@/lib/caseFile";
import { GlassTabs, LensPress } from "@/components/GlassTabs";
import { GlassSelect } from "@/components/GlassSelect";
import { EvidenceViewer } from "@/components/EvidenceViewer";
import { CourtroomScene } from "@/components/CourtroomScene";
import { ChainSigil, SigilButton, readLetters, type Flight } from "@/components/ChainSigil";
import { accountCases, flushCases, keepCase, mergeCases } from "@/lib/accountCases";
import { GROUNDS, defenseWouldObject, ground as groundById, groundFromWords, isObjection, type ExamType } from "@/lib/evidence";
import { examFor, qaFor, review, trialText } from "@/lib/trial";

type RuleQuote = { number: string; title: string; text: string; source: string };
type Ruling = { sustained: boolean; ground: string | null; label?: string; line: string; reason: string; rule: RuleQuote | null };
type Stand = { witness: string; by: "you" | "defense"; exam: ExamType };

const PRESSABLE = ".cr-page button.cr-glass, .cr-page a.cr-glass, .cr-page .cr-send, .cr-page .cr-icon, .cr-page .cr-recent button, .cr-page .cr-pip-empty";

// The QuizAI case room, staged in the 3D courtroom built in Blender. Generate a fictional case,
// then argue it against the AI defense lawyer (the barrister standing in the well) while the
// judge presides and grades you. The camera cuts to whoever has the floor. Your webcam
// shows as a corner picture and can be recorded; the video never leaves this device.

type Blueprint = { id: string; title: string; category: string };
type ActionNote = { id: string; text: string; done: boolean; doneAt?: number };
type Saved = { file: CaseFile; turns: DebateTurn[]; actions: ActionNote[]; notes: string; feedback: CaseFeedback | null; at: number; trial?: TrialEvent[] };
type Shot = "wide" | "you" | "defense" | "judge" | "witness";

// public/scenes/standing.glb: people 0 and 2 are women, 1 and 3 are men.
const MODELS = { woman: [0, 2], man: [1, 3], any: [0, 1, 2, 3] };
/** The courtroom model for a witness: matches woman or man, and varies between witnesses of a kind. */
function modelFor(file: CaseFile, id: string): number {
  const all = file.witnesses ?? [];
  const kinds = all.map((w) => witnessGender(w, file) ?? "any");
  const at = Math.max(0, all.findIndex((w) => w.id === id));
  const pool = MODELS[kinds[at] ?? "any"];
  return pool[kinds.slice(0, at).filter((k) => k === kinds[at]).length % pool.length];
}

const SHOTS: Record<Shot, { src: string; alt: string; who: string }> = {
  wide: { src: "/court/wide.jpg", alt: "The courtroom from the gallery", who: "Courtroom" },
  you: { src: "/court/you.jpg", alt: "Your view from counsel table: the defense lawyer and the judge", who: "You, counsel" },
  defense: { src: "/court/defense.jpg", alt: "The defense lawyer standing in the well", who: "Defense counsel" },
  judge: { src: "/court/judge.jpg", alt: "The judge at the bench", who: "The Court" },
  witness: { src: "/court/wide.jpg", alt: "The witness stand", who: "Witness" },
};

const STORE = "octopus:case-room";
const DIFFICULTY = [["foundation", "Foundation"], ["intermediate", "Intermediate"], ["advanced", "Advanced"], ["expert", "Expert"]] as const;
const ROLES = ["Counsel for the plaintiff", "Counsel for the company", "Counsel for the founder", "Counsel for the employee"];
const CRIMINAL_ROLES = ["Prosecutor for the State", "Counsel for the defendant"];
const OWN = "My own case";
const STATES = ["Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "District of Columbia", "Florida", "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan", "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire", "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming"];

type SpeechRec = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null; onerror: (() => void) | null;
  start: () => void; stop: () => void;
};

function readStore(): Record<string, Saved> {
  try { return JSON.parse(localStorage.getItem(STORE) || "{}") as Record<string, Saved>; } catch { return {}; }
}
function writeStore(all: Record<string, Saved>) {
  const keep = Object.fromEntries(Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 8));
  try { localStorage.setItem(STORE, JSON.stringify(keep)); } catch { /* storage full or blocked */ }
}

export function CaseRoom({ blueprints }: { blueprints: Blueprint[] }) {
  // Setup
  const categories = [...new Set(blueprints.map((b) => b.category))];
  const [category, setCategory] = useState(categories[0] ?? "");
  const kinds = blueprints.filter((b) => b.category === category);
  const [blueprintId, setBlueprintId] = useState(kinds[0]?.id ?? "");
  const roles = category === "Criminal" ? CRIMINAL_ROLES : ROLES;
  const pickCategory = (c: string) => {
    setCategory(c);
    setBlueprintId(blueprints.find((b) => b.category === c)?.id ?? "");
    setRole(c === "Criminal" ? CRIMINAL_ROLES[0] : ROLES[0]);
  };
  const [custom, setCustom] = useState("");
  const [difficulty, setDifficulty] = useState("intermediate");
  const [state, setState] = useState("California");
  const [role, setRole] = useState(ROLES[0]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [recent, setRecent] = useState<Saved[]>([]);
  // The case
  const [file, setFile] = useState<CaseFile | null>(null);
  const [turns, setTurns] = useState<DebateTurn[]>([]);
  const [actions, setActions] = useState<ActionNote[]>([]);
  const [suggested, setSuggested] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [feedback, setFeedback] = useState<CaseFeedback | null>(null);
  const [showIssues, setShowIssues] = useState(false);
  const [draft, setDraft] = useState("");
  const [newAction, setNewAction] = useState("");
  const [copied, setCopied] = useState(false);
  // The courtroom camera
  const [shot, setShot] = useState<Shot>("wide");
  const [speaking, setSpeaking] = useState(false);
  // Webcam, recording, speech
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recRef = useRef<SpeechRec | null>(null);
  const baseDraft = useRef("");
  const [camOn, setCamOn] = useState(false);
  const [recording, setRecording] = useState(false);
  const [clip, setClip] = useState<{ url: string; ext: string } | null>(null);
  const [listening, setListening] = useState(false);
  const [canListen, setCanListen] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const transcriptRef = useRef<HTMLDivElement>(null);
  // The trial: witnesses on the stand, objections, rulings, exhibits
  const [mode, setMode] = useState<"argue" | "trial">("argue");
  const [trial, setTrial] = useState<TrialEvent[]>([]);
  const trialRef = useRef<TrialEvent[]>([]);
  const [stand, setStand] = useState<Stand | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const pendingRef = useRef<string | null>(null);
  const [lastRuling, setLastRuling] = useState<Ruling | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [step, setStep] = useState(-1);
  const objectRef = useRef<(g: string, words?: string) => void>(() => {});

  // Recent cases come from this browser and, when signed in, from the account.
  const accountRef = useRef<Saved[]>([]);
  const loadCases = useCallback(async () => {
    const show = () => setRecent(mergeCases(Object.values(readStore()), accountRef.current));
    show();
    const list = await accountCases<Saved>();
    if (list) { accountRef.current = list; show(); }
  }, []);
  useEffect(() => {
    const hidden = () => { if (document.visibilityState === "hidden") flushCases(); };
    window.addEventListener("account:changed", loadCases);
    document.addEventListener("visibilitychange", hidden);
    return () => { window.removeEventListener("account:changed", loadCases); document.removeEventListener("visibilitychange", hidden); };
  }, [loadCases]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadCases();
      const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
      setCanListen(Boolean(w.SpeechRecognition || w.webkitSpeechRecognition));
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadCases]);

  useEffect(() => {
    if (!file) return;
    const saved: Saved = { file, turns, actions, notes, feedback, trial, at: Date.now() };
    const all = readStore();
    all[file.id] = saved;
    writeStore(all);
    accountRef.current = mergeCases([saved], accountRef.current);
    keepCase(saved);
  }, [file, turns, actions, notes, feedback, trial]);

  useEffect(() => { transcriptRef.current?.scrollTo({ top: transcriptRef.current.scrollHeight, behavior: "smooth" }); }, [turns, trial, mode]);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    recRef.current?.stop();
    voiceGen.current++;
    voiceAudio.current?.pause();
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  }, []);

  // The picture-in-picture video element mounts with the room, so attach the stream when it appears.
  useEffect(() => {
    if (camOn && videoRef.current && streamRef.current && videoRef.current.srcObject !== streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  });

  // ElevenLabs voices (James for the defense lawyer, Jessica for the judge) through /api/speak, played in order.
  // A 501 (no key set) or any failure drops back to the browser's own voices.
  const remoteOk = useRef<boolean | null>(null);
  const voiceGen = useRef(0);
  const voiceChain = useRef<Promise<void>>(Promise.resolve());
  const voiceAudio = useRef<HTMLAudioElement | null>(null);
  const voiceCache = useRef(new Map<string, string>());
  function speakRemote(text: string, who: "defense" | "judge", queue: boolean) {
    if (!queue) { voiceGen.current++; voiceAudio.current?.pause(); voiceChain.current = Promise.resolve(); }
    const gen = voiceGen.current;
    const k = `${who}:${text}`;
    const fetching = (async () => {
      const hit = voiceCache.current.get(k);
      if (hit) return hit;
      const res = await fetch("/api/speak", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ who, text }) });
      if (!res.ok) { if (res.status === 501) remoteOk.current = false; throw new Error("voice"); }
      remoteOk.current = true;
      const url = URL.createObjectURL(await res.blob());
      voiceCache.current.set(k, url);
      return url;
    })();
    voiceChain.current = voiceChain.current.then(async () => {
      try {
        const url = await fetching;
        if (gen !== voiceGen.current) return;
        const a = new Audio(url);
        voiceAudio.current = a;
        setSpeaking(true);
        await new Promise<void>((done) => { a.onended = () => done(); a.onerror = () => done(); a.onpause = () => done(); void a.play().catch(() => done()); });
        if (gen === voiceGen.current) setSpeaking(false);
      } catch {
        if (gen === voiceGen.current) speakLocal(text, who, true);
      }
    });
  }
  function speak(text: string, who: "defense" | "judge" | "witness", queue = false) {
    if (!voiceOn || typeof window === "undefined") return;
    if (who !== "witness" && remoteOk.current !== false) { speakRemote(text, who, queue); return; }
    speakLocal(text, who, queue);
  }
  function speakLocal(text: string, who: "defense" | "judge" | "witness", queue = false) {
    if (!voiceOn || typeof window === "undefined" || !window.speechSynthesis) return;
    if (!queue) window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.startsWith("en"));
    // A different voice for the bench, the defense and the witness, where the browser has more than one.
    const pick = who === "judge" ? voices.find((v) => /uk|gb|george|daniel|arthur/i.test(`${v.name} ${v.lang}`)) ?? voices[1]
      : who === "witness" ? voices.find((v) => /zira|samantha|female|aria|jenny/i.test(v.name)) ?? voices[2] ?? voices[0] : voices[0];
    if (pick) u.voice = pick;
    u.rate = who === "judge" ? 0.95 : 1.02;
    u.pitch = who === "judge" ? 0.85 : who === "witness" ? 1.08 : 1;
    u.onstart = () => setSpeaking(true);
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(u);
  }
  function hush() { voiceGen.current++; voiceAudio.current?.pause(); window.speechSynthesis?.cancel(); setSpeaking(false); }

  function open(saved: Saved, fresh = false) {
    setFile(saved.file); setTurns(saved.turns); setActions(saved.actions); setNotes(saved.notes); setFeedback(saved.feedback);
    setSuggested([]); setShowIssues(false); setDraft(""); setError("");
    trialRef.current = saved.trial ?? []; setTrial(trialRef.current);
    setStand(null); setPendingQ(null); setLastRuling(null); setViewer(null); setStep(-1); setMode("argue");
    if (saved.feedback) setShot("judge");
    else if (fresh && saved.file.defenseOpening) { setShot("defense"); speak(saved.file.defenseOpening, "defense"); }
    else setShot("you");
  }

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy("Writing your case…");
    setError("");
    try {
      const res = await fetch("/api/case-generate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ blueprintId: blueprintId === "own" ? "" : blueprintId, custom, difficulty, state, role }),
      });
      const data = await res.json().catch(() => ({}));
      window.dispatchEvent(new Event("billing:changed"));
      if (!res.ok || !data.case) throw new Error(data.error ?? "Couldn't write the case.");
      const c = data.case as CaseFile;
      open({ file: c, turns: c.defenseOpening ? [{ who: "defense", text: c.defenseOpening }] : [], actions: c.tasks.map((t) => ({ id: crypto.randomUUID(), text: t, done: false })), notes: "", feedback: null, at: Date.now() }, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't write the case.");
    } finally {
      setBusy("");
    }
  }

  // ---- webcam and recording ----
  async function startCamera() {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: true });
      streamRef.current = stream;
      setCamOn(true);
    } catch {
      setError("Couldn't open your camera. Allow camera and microphone for this site, then try again.");
    }
  }
  function stopCamera() {
    if (recording) stopRecording();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCamOn(false);
  }
  function startRecording() {
    const stream = streamRef.current;
    if (!stream) return;
    const type = ["video/webm;codecs=vp9,opus", "video/webm", "video/mp4"].find((t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t)) ?? "";
    const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    chunksRef.current = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
    rec.onstop = () => {
      const mime = rec.mimeType || type || "video/webm";
      const blob = new Blob(chunksRef.current, { type: mime });
      setClip((old) => { if (old) URL.revokeObjectURL(old.url); return { url: URL.createObjectURL(blob), ext: mime.includes("mp4") ? "mp4" : "webm" }; });
    };
    rec.start(1000);
    recorderRef.current = rec;
    setRecording(true);
  }
  function stopRecording() {
    recorderRef.current?.stop();
    recorderRef.current = null;
    setRecording(false);
  }

  // ---- speech to text ----
  function toggleListening() {
    if (listening) { recRef.current?.stop(); return; }
    const w = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    baseDraft.current = draft ? `${draft.trim()} ` : "";
    let finals = "";
    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const said = r[0].transcript;
        // Saying "Objection, hearsay" while a defense question waits raises the objection.
        if (pendingRef.current && isObjection(said)) {
          if (r.isFinal) objectRef.current(groundFromWords(said)?.id ?? "", said.trim());
          continue;
        }
        if (r.isFinal) finals += `${said.trim()} `;
        else interim += said;
      }
      setDraft(`${baseDraft.current}${finals}${interim}`.trimStart());
    };
    rec.onend = () => { setListening(false); recRef.current = null; };
    rec.onerror = () => { setListening(false); recRef.current = null; };
    hush();
    setShot("you");
    rec.start();
    recRef.current = rec;
    setListening(true);
  }

  // ---- the debate ----
  async function argue() {
    const text = draft.trim();
    if (!file || !text || busy) return;
    recRef.current?.stop();
    const next: DebateTurn[] = [...turns, { who: "you", text }];
    setTurns(next);
    setDraft("");
    setShot("defense");
    setBusy("The defense is considering your argument…");
    setError("");
    try {
      const res = await fetch("/api/case-debate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ case: file, turns: next, mode: "reply" }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.reply) throw new Error(data.error ?? "The defense couldn't answer.");
      setTurns((cur) => [...cur, { who: "defense", text: String(data.reply) }]);
      if (Array.isArray(data.actions)) setSuggested((cur) => [...new Set([...data.actions.map(String), ...cur])].slice(0, 6));
      speak(String(data.reply), "defense");
    } catch (err) {
      setError(err instanceof Error ? err.message : "The defense couldn't answer.");
      setShot("you");
    } finally {
      setBusy("");
    }
  }

  async function finish() {
    if (!file || busy || (!turns.some((t) => t.who === "you") && !trial.some((e) => e.who === "you" && e.kind === "question"))) return;
    recRef.current?.stop();
    if (recording) stopRecording();
    hush();
    setStand(null); setPendingQ(null);
    setShot("judge");
    setBusy("The judge is reviewing the arguments…");
    setError("");
    try {
      const res = await fetch("/api/case-debate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ case: file, turns, mode: "feedback", trial: trialText(file, trialRef.current) }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.feedback) throw new Error(data.error ?? "Couldn't grade the debate.");
      const fb = data.feedback as CaseFeedback;
      setFeedback(fb);
      setShowIssues(true);
      if (fb.ruling) speak(fb.ruling, "judge");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't grade the debate.");
    } finally {
      setBusy("");
    }
  }

  // ---- the trial ----
  const witnesses = file?.witnesses ?? [];
  const onStand: Witness | null = witnesses.find((w) => w.id === stand?.witness) ?? null;
  const setPendingQ = (q: string | null) => { pendingRef.current = q; setPending(q); };
  const push = (e: Omit<TrialEvent, "at">) => {
    trialRef.current = [...trialRef.current, { ...e, at: Date.now() }];
    setTrial(trialRef.current);
  };
  async function court(body: Record<string, unknown>) {
    const res = await fetch("/api/case-trial", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ case: file, ...body }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? "The court couldn't continue. Try again.");
    return data as Record<string, unknown>;
  }
  async function attempt(label: string, run: () => Promise<void>) {
    setBusy(label);
    setError("");
    try { await run(); } catch (err) { setError(err instanceof Error ? err.message : "The court couldn't continue. Try again."); } finally { setBusy(""); }
  }
  function rule(r: Ruling, w: Witness) {
    push({ kind: "ruling", who: "judge", witness: w.id, text: r.line, rule: r.rule?.number, sustained: r.sustained, ground: r.ground ?? undefined });
    setLastRuling(r);
    setShot("judge");
    speak(r.line, "judge", true);
  }

  function callWitness(w: Witness) {
    if (busy || pending) return;
    hush();
    push({ kind: "call", who: "you", witness: w.id, text: `${w.name}, ${w.role}` });
    setStand({ witness: w.id, by: "you", exam: examFor(w, "you") });
    setMode("trial"); setLastRuling(null); setShot("witness");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function answer(w: Witness, exam: ExamType, question: string, by: "you" | "defense") {
    setBusy(`${w.name} is answering…`);
    const r = await court({ mode: "answer", witness: w.id, exam, question, by, history: qaFor(trialRef.current, w.id) });
    const said = String(r.answer ?? "");
    push({ kind: "answer", who: w.id, witness: w.id, text: said });
    setShot("witness");
    speak(said, "witness", true);
  }

  /** The student questions the witness on the stand. The defense objects when the question is plainly improper. */
  function ask() {
    const text = draft.trim();
    if (!onStand || !stand || stand.by !== "you" || !text || busy) return;
    recRef.current?.stop();
    const w = onStand, exam = stand.exam;
    const asked = qaFor(trialRef.current, w.id).map((x) => x.q);
    push({ kind: "question", who: "you", witness: w.id, text, exam });
    setDraft(""); setLastRuling(null);
    void attempt("The court is listening…", async () => {
      const g = defenseWouldObject(text, exam, asked);
      if (g) {
        push({ kind: "objection", who: "defense", witness: w.id, ground: g.id, text: `Objection, ${g.label.toLowerCase()}.` });
        setShot("defense");
        speak(`Objection, Your Honor. ${g.label}.`, "defense");
        setBusy("The judge is ruling on the objection…");
        const r = (await court({ mode: "objection", witness: w.id, exam, question: text, ground: g.id, by: "defense", history: qaFor(trialRef.current, w.id) })) as unknown as Ruling;
        rule(r, w);
        if (r.sustained) return;
      }
      await answer(w, exam, text, "you");
    });
  }

  /** The defense asks its next question, or finishes with the witness. */
  async function defenseNext(w: Witness, exam: ExamType) {
    setBusy("The defense is preparing its next question…");
    const r = await court({ mode: "examine", witness: w.id, exam, history: qaFor(trialRef.current, w.id) });
    const q = String(r.question ?? "");
    if (r.done || !q) {
      push({ kind: "excused", who: "judge", witness: w.id, text: `${w.name} is excused.` });
      speak("No further questions, Your Honor.", "defense", true);
      setStand(null); setShot("you");
      return;
    }
    push({ kind: "question", who: "defense", witness: w.id, text: q, exam, ground: r.improper ? String(r.improper) : undefined });
    setPendingQ(q);
    setShot("defense");
    speak(q, "defense", true);
  }

  function passWitness() {
    if (!onStand || !stand || busy) return;
    const w = onStand, exam = examFor(w, "defense");
    setStand({ witness: w.id, by: "defense", exam });
    setLastRuling(null);
    void attempt("The defense is preparing its questions…", () => defenseNext(w, exam));
  }

  function excuse() {
    if (!onStand || busy) return;
    push({ kind: "excused", who: "you", witness: onStand.id, text: `${onStand.name} is excused.` });
    setStand(null); setPendingQ(null); setShot("you");
  }

  /** The student objects to the defense question waiting for an answer. */
  function object(groundId: string, words?: string) {
    const q = pendingRef.current;
    if (!q || !onStand || !stand) return;
    recRef.current?.stop();
    const w = onStand, exam = stand.exam, g = groundById(groundId);
    setPendingQ(null);
    push({ kind: "objection", who: "you", witness: w.id, ground: groundId || undefined, text: words || `Objection, ${g?.label.toLowerCase() ?? "Your Honor"}.` });
    void attempt("The judge is ruling on your objection…", async () => {
      const r = (await court({ mode: "objection", witness: w.id, exam, question: q, ground: groundId, words, by: "you", history: qaFor(trialRef.current, w.id) })) as unknown as Ruling;
      rule(r, w);
      if (!r.sustained) await answer(w, exam, q, "defense");
      await defenseNext(w, exam);
    });
  }
  objectRef.current = object;

  function letItGo() {
    const q = pendingRef.current;
    if (!q || !onStand || !stand) return;
    const w = onStand, exam = stand.exam;
    setPendingQ(null); setLastRuling(null);
    void attempt(`${w.name} is answering…`, async () => { await answer(w, exam, q, "defense"); await defenseNext(w, exam); });
  }

  function showExhibit(e: Evidence) {
    if (!onStand || stand?.by !== "you") return;
    push({ kind: "evidence", who: "you", witness: onStand.id, exhibit: e.id, text: `${e.id}, ${e.title}` });
    setDraft((d) => d || `I'm showing you ${e.id}, ${e.title}. `);
    setShot("witness");
  }

  // Ticking an action sends its letters rising into the symbol behind the judge.
  const [flight, setFlight] = useState<Flight | null>(null);
  const finished = actions.filter((a) => a.done && a.id !== flight?.id);
  const lastDone = [...finished].sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0))[0];
  // On a phone the actions live in a drawer, opened from the button at the top right.
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    if (!menu) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [menu]);
  const toggleAction = (a: ActionNote, row: HTMLElement | null) => {
    if (menu && !a.done) { window.scrollTo(0, 0); setMenu(false); } // clear the way so the letters can be seen
    setActions((cur) => cur.map((x) => (x.id === a.id ? { ...x, done: !x.done, doneAt: Date.now() } : x)));
    if (a.done || !row || window.matchMedia("(prefers-reduced-motion: reduce)").matches) { setFlight(null); return; }
    const words = row.querySelector<HTMLElement>(".cr-strike");
    const letters = words && readLetters(words, a.id);
    if (!letters) return;
    setFlight(letters);
    setShot("wide"); // the view that shows the judge head on
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Light or night, remembered on this device.
  const [night, setNight] = useState(false);
  useEffect(() => { setNight(window.localStorage.getItem("cr-theme") === "night"); }, []);
  useEffect(() => {
    document.body.style.background = night ? "#0e1016" : "#efefee";
    document.documentElement.style.colorScheme = night ? "dark" : "light";
  }, [night]);
  const toggleNight = () => setNight((v) => { window.localStorage.setItem("cr-theme", v ? "light" : "night"); return !v; });
  const extras = (
    <>
      <button type="button" className="cr-theme cr-pill cr-glass" onClick={toggleNight} aria-pressed={night}>{night ? "☀ Light" : "☾ Night"}</button>
      {flight && <ChainSigil flight={flight} night={night} onDone={() => setFlight(null)} />}
    </>
  );

  // Removing an action lets it glide out first, then drops it from the list.
  const [leaving, setLeaving] = useState<string[]>([]);
  const removeAction = (id: string) => {
    setLeaving((cur) => [...cur, id]);
    window.setTimeout(() => { setActions((cur) => cur.filter((x) => x.id !== id)); setLeaving((cur) => cur.filter((x) => x !== id)); }, 260);
  };
  const addAction = (text: string) => { const t = text.trim(); if (t) setActions((cur) => [...cur, { id: crypto.randomUUID(), text: t.slice(0, 240), done: false }]); };


  // ---- what the courtroom shows ----
  const onAir = speaking && (shot === "defense" || shot === "judge");
  const status = busy || (onAir ? `${SHOTS[shot].who} is speaking` : listening ? "Listening…" : "");

  const top = (
    <div className="cr-top">
      <LensPress selector={PRESSABLE} />
      <div className="cr-hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="cr-glow" src="/figma/glow.svg" alt="" aria-hidden />
        <div className="cr-masked">
          <div className="cr-fill">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/figma/stage-fill.svg" alt="" aria-hidden />
          </div>
          {(Object.keys(SHOTS) as Shot[]).map((k) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={k} src={SHOTS[k].src} alt={shot === k ? SHOTS[k].alt : ""} aria-hidden={shot !== k} className={`cr-shot${shot === k ? " on" : ""}`} />
          ))}
          <CourtroomScene shot={shot} speaking={onAir} night={night} sigil={finished.map((a) => a.text).join(" ")}
            witness={file && stand ? modelFor(file, stand.witness) : null} evidence={Boolean(file && viewer)} />
          <div className="cr-haze" />
        </div>
      </div>

      <header className="cr-head">
        <div className="cr-title">
          <h1>Case room</h1>
          <p>Argue a fictional case before the judge, against the defense lawyer in the well.</p>
        </div>
        {file && (
          <nav className="cr-cams">
            <GlassTabs label="Courtroom cameras" value={shot} onChange={(id) => setShot(id as Shot)}
              options={(Object.keys(SHOTS) as Shot[]).filter((k) => k !== "witness" || stand || shot === "witness").map((k) => ({ id: k, label: SHOTS[k].who }))} />
          </nav>
        )}
      </header>

      {/* Clicking the symbol brings the action finished last back into the list. */}
      {lastDone && <SigilButton label={`Bring back: ${lastDone.text}`} onClick={() => toggleAction(lastDone, null)} />}

      <div className="cr-overlay">
        <div className="cr-status" aria-live="polite">
          {status && (
            <span className="cr-chip cr-glass">
              {onAir && <span className="cr-eq" aria-hidden><i /><i /><i /></span>}
              {status}
            </span>
          )}
        </div>
        {file && (
          <div key={camOn ? "live" : "off"} className={`cr-pip cr-glide-up${camOn ? " live" : ""}`}>
            {camOn ? (
              <>
                <video ref={videoRef} muted playsInline aria-label="Your camera" />
                {recording && <span className="cr-rec">● REC</span>}
                <div className="cr-pip-bar cr-glide-up">
                  {recording
                    ? <button type="button" onClick={stopRecording} className="cr-pill cr-glass">Stop recording</button>
                    : <button type="button" onClick={startRecording} className="cr-pill cr-glass">Record</button>}
                  <button type="button" onClick={stopCamera} className="cr-pill cr-glass">Camera off</button>
                </div>
              </>
            ) : (
              <button type="button" className="cr-pip-empty" onClick={() => void startCamera()} aria-label="Turn on your camera" title="Turn on your camera">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/figma/person.svg" alt="" width={87} height={145} />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );

  // ---- setup ----
  if (!file) {
    return (
      <div className={`cr-page${night ? " night" : ""}`}>
        <style>{CSS}</style>
        {top}
        {extras}
        <div className="cr-setup-grid">
          <section className="cr-panel cr-setup" aria-label="New case">
            <h2>New case</h2>
            <form onSubmit={generate} className="cr-form">
              <div className="cr-field cr-wide">
                <span>Area of law</span>
                <GlassTabs role="radiogroup" label="Area of law" className="cr-seg" value={category} onChange={pickCategory}
                  options={categories.map((c) => ({ id: c, label: c }))} />
              </div>
              <div className="cr-field">
                <span>Kind of case</span>
                <GlassSelect label="Kind of case" value={blueprintId} onChange={setBlueprintId}
                  options={[...kinds.map((b) => ({ value: b.id, label: b.title })), { value: "own", label: OWN }]} />
              </div>
              <div className="cr-field">
                <span>State</span>
                <GlassSelect label="State" value={state} onChange={setState} options={STATES.map((s) => ({ value: s, label: s }))} />
              </div>
              <div className="cr-field">
                <span>You play</span>
                <GlassSelect label="You play" value={role} onChange={setRole} options={roles.map((r) => ({ value: r, label: r }))} />
              </div>
              <div className="cr-field cr-wide">
                <span id="cr-level">Difficulty</span>
                <GlassTabs role="radiogroup" label="Difficulty" className="cr-seg" value={difficulty} onChange={setDifficulty}
                  options={DIFFICULTY.map(([id, label]) => ({ id, label }))} />
              </div>
              <label className="cr-field cr-wide">
                <span>{blueprintId === "own" ? "Describe the case" : "Your angle (optional)"}</span>
                <textarea rows={2} value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={400}
                  placeholder={blueprintId === "own" ? (category === "Criminal" ? "e.g. a clerk is charged with stealing from the register on a night shift" : "e.g. a supplier delivered late and the buyer lost a major client") : (category === "Criminal" ? "e.g. the only witness had a poor view of the scene" : "e.g. make the contract silent on late delivery")} />
              </label>
              <div className="cr-wide cr-row">
                <button type="submit" className="cr-pill cr-glass cr-strong" disabled={Boolean(busy)}>{busy || "Generate case"}</button>
                <span className="cr-hint">A fictional case for practice, not legal advice. The case and everyone in the courtroom are played by Claude. Your video stays on this device.</span>
              </div>
              {error && <p role="alert" className="cr-error cr-wide cr-glide">{error}</p>}
            </form>
          </section>
          {recent.length > 0 && (
            <section className="cr-panel" aria-label="Recent cases">
              <h2>Recent cases</h2>
              <div className="cr-recent">
                {recent.map((r) => (
                  <button key={r.file.id} type="button" onClick={() => open(r)}>
                    <span className="cr-recent-title">{r.file.title}</span>
                    <span className="cr-hint">{r.file.jurisdiction} · {r.turns.filter((t) => t.who === "you").length} arguments{r.feedback ? " · ruled" : ""}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    );
  }

  // ---- the room ----
  const yourTurns = turns.filter((t) => t.who === "you").length;
  const asking = mode === "trial" && stand?.by === "you" && Boolean(onStand) && !pending;
  const askedAny = trial.some((e) => e.who === "you" && e.kind === "question");
  const notes2 = feedback && trial.length ? review(file, trial) : null;
  const replayAt = (i: number) => {
    const e = trial[i];
    if (!e) return;
    setStep(i);
    setShot(e.who === "you" ? "you" : e.who === "defense" ? "defense" : e.who === "judge" ? "judge" : "wide");
    if (e.who !== "you" && e.kind !== "call" && e.kind !== "evidence" && e.kind !== "excused") speak(e.text, e.who === "defense" ? "defense" : e.who === "judge" ? "judge" : "witness");
  };
  return (
    <div className={`cr-page${night ? " night" : ""}`}>
      <style>{CSS}</style>
      {top}
      {extras}
      <button type="button" className="cr-burger" aria-label="Actions" aria-expanded={menu} aria-controls="cr-acts" onClick={() => setMenu(true)}>
        <i /><i /><i />
        {actions.some((a) => !a.done) && <b>{actions.filter((a) => !a.done).length}</b>}
      </button>
      <div className={`cr-grid${menu ? " menu-open" : ""}`}>
        <section className="cr-panel cr-file" aria-label="Case file">
          <button type="button" className="cr-link" onClick={() => { stopCamera(); hush(); setFile(null); setShot("wide"); flushCases(); void loadCases(); }}>← All cases</button>
          <h2>{file.title}</h2>
          <p>{file.notice}</p>
          <p>{file.jurisdiction}{file.asOf ? ` · as of ${file.asOf}` : ""} · You: {file.role}</p>
          <h3>Your client</h3>
          <p>{file.client}</p>
          {file.goals.length > 0 && <ul>{file.goals.map((g) => <li key={g}>{g}</li>)}</ul>}
          <h3>Facts</h3>
          <ol>{file.facts.map((f, i) => <li key={i}>{f.when ? `${f.when} ` : ""}{f.text}</li>)}</ol>
          {witnesses.length > 0 && (<>
            <h3>Witnesses</h3>
            <ul className="cr-people">
              {witnesses.map((w) => (
                <li key={w.id}>
                  <details>
                    <summary><b>{w.name}</b>, {w.role} <span className="cr-hint">({w.side === "client" ? "your side" : w.side === "opposing" ? "their side" : "neutral"})</span></summary>
                    <p className="cr-statement">Prior statement: “{w.statement}”</p>
                  </details>
                  <button type="button" className="cr-link cr-inline" disabled={Boolean(busy || pending) || stand?.witness === w.id} onClick={() => callWitness(w)}>
                    {stand?.witness === w.id ? "On the stand" : "Call to the stand"}
                  </button>
                </li>
              ))}
            </ul>
          </>)}
          {(file.evidence ?? []).length > 0 && (<>
            <h3>Evidence</h3>
            <ul className="cr-people">
              <li><button type="button" className="cr-link cr-inline" onClick={() => setViewer("scene")}>Walk the office in 3D</button></li>
              {file.evidence!.map((e) => (
                <li key={e.id}><button type="button" className="cr-link" onClick={() => setViewer(e.id)}><b>{e.id}</b> {e.title} <span className="cr-hint">· {e.kind}</span></button></li>
              ))}
            </ul>
          </>)}
          {(file.timeline ?? []).length > 0 && (<>
            <h3>Timeline</h3>
            <ol className="cr-timeline">
              {file.timeline!.map((t, i) => <li key={i} className={t.disputed ? "disputed" : ""}><b>{t.when}</b> {t.event}{t.disputed && <span className="cr-hint"> · disputed</span>}</li>)}
            </ol>
          </>)}
          {file.documents.length > 0 && (<>
            <h3>Exhibits</h3>
            <ul>{file.documents.map((d) => <li key={d.name}><b>{d.name}:</b> {d.summary}</li>)}</ul>
          </>)}
          {(file.rules ?? []).length > 0 && (<>
            <h3>Rules</h3>
            <ul>{file.rules.map((r) => <li key={r.name}><b>{r.name}:</b> {r.text}</li>)}</ul>
          </>)}
          {file.sources.length > 0 && (<>
            <h3>Where the law lives</h3>
            <ul>{file.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.name} ↗</a></li>)}</ul>
          </>)}
          <button type="button" className="cr-link" aria-expanded={showIssues} onClick={() => setShowIssues((v) => !v)}>{showIssues ? "Hide the issues" : "Reveal the issues (try first)"}</button>
          {showIssues && <ul className="cr-glide">{file.issues.map((x) => <li key={x}>{x}</li>)}</ul>}
          {showIssues && (file.conflicts ?? []).length > 0 && (
            <ul className="cr-glide">
              {file.conflicts!.map((c) => (
                <li key={c.topic}><b>Conflict, {c.topic}:</b> {c.versions.map((v) => `${witnesses.find((w) => w.id === v.witness)?.name ?? v.witness} says ${v.says}`).join(" / ")}</li>
              ))}
            </ul>
          )}
        </section>

        <div className="cr-middle">
          <section className="cr-panel cr-transcript-panel" aria-label="Transcript">
            <div className="cr-panel-head">
              <h3 className="cr-panel-title">Transcript</h3>
              {witnesses.length > 0 && (
                <GlassTabs label="Transcript view" className="cr-mini" value={mode} onChange={(id) => setMode(id as "argue" | "trial")}
                  options={[{ id: "argue", label: "Argument" }, { id: "trial", label: "Witnesses" }]} />
              )}
            </div>
            <div ref={transcriptRef} className="cr-transcript" aria-live="polite">
              {mode === "trial" && trial.length === 0 && <p className="cr-hint">Call a witness from the case file to begin. Your side&apos;s witnesses are examined on direct, the other side&apos;s on cross.</p>}
              {mode === "trial" && trial.map((e, i) => {
                const name = witnesses.find((w) => w.id === e.witness)?.name ?? "";
                const who = e.who === "you" ? "You" : e.who === "defense" ? "Defense counsel" : e.who === "judge" ? "The Court" : name;
                if (e.kind === "call" || e.kind === "excused" || e.kind === "evidence") {
                  return <p key={i} className="cr-event">{e.kind === "call" ? `${who} called ${e.text}.` : e.kind === "evidence" ? `${who === "You" ? "You showed" : `${who} showed`} ${e.text}.` : e.text}</p>;
                }
                return (
                  <div key={i} className={`cr-turn ${e.who === "you" ? "you" : ""} k-${e.kind}${e.kind === "ruling" ? (e.sustained ? " sustained" : " overruled") : ""}`}>
                    <span className="cr-who">{who}{e.kind === "question" && e.exam ? ` · ${e.exam}` : ""}{e.kind === "ruling" && e.rule ? ` · ${e.rule}` : ""}</span>
                    {e.text}
                  </div>
                );
              })}
              {mode === "argue" && turns.map((t, i) => (
                <button key={i} type="button" className={`cr-turn ${t.who}`} title={t.who === "defense" ? "Replay on the courtroom camera" : "Show on the courtroom camera"}
                  onClick={() => { setShot(t.who === "defense" ? "defense" : "you"); if (t.who === "defense") speak(t.text, "defense"); }}>
                  <span className="cr-who">{t.who === "you" ? "You" : "Defense counsel"}</span>
                  {t.text}
                </button>
              ))}
              {busy && <p className="cr-hint">{busy}</p>}
            </div>
          </section>

          {pending && onStand && (
            <div className="cr-objection cr-glass cr-glide" role="group" aria-label="Object to the defense question">
              <p><b>Defense asks {onStand.name}:</b> “{pending}”</p>
              <div className="cr-grounds">
                <span className="cr-hint">{canListen ? "Say “Objection” and the ground, or pick one:" : "Object on a ground, or let the witness answer:"}</span>
                {GROUNDS.filter((g) => g.id !== "scope").map((g) => (
                  <button key={g.id} type="button" className="cr-ground" onClick={() => object(g.id)}>{g.label}</button>
                ))}
              </div>
              <button type="button" className="cr-pill cr-glass" onClick={letItGo}>No objection</button>
            </div>
          )}

          <form className="cr-composer cr-glass" onSubmit={(e) => { e.preventDefault(); if (asking) ask(); else void argue(); }}>
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} onFocus={() => { if (!busy) setShot("you"); }} aria-label={asking ? `Your question for ${onStand?.name}` : "Your argument"}
              placeholder={asking ? `Ask ${onStand?.name} a question (${stand?.exam})` : canListen ? "Speak" : "Type your argument"}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (asking) ask(); else void argue(); } }} />
            <div className="cr-trailing">
              {canListen && (
                <button type="button" onClick={toggleListening} className={`cr-icon${listening ? " on" : ""}`} aria-pressed={listening} aria-label={listening ? "Stop speaking" : "Speak"} title={listening ? "Stop speaking" : "Speak"}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/figma/mic.svg" alt="" width={24} height={24} />
                </button>
              )}
              <button type="submit" className="cr-send" disabled={!draft.trim() || Boolean(busy) || Boolean(pending) || (mode === "trial" && !asking)} aria-label={asking ? "Ask" : "Argue"} title={asking ? "Ask" : "Argue"}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/figma/send.svg" alt="" width={24} height={24} />
              </button>
            </div>
          </form>

          {lastRuling && (
            <details className={`cr-rulecard cr-glide${lastRuling.sustained ? " sustained" : ""}`} key={trial.length}>
              <summary><b>{lastRuling.sustained ? "Sustained" : "Overruled"}</b>{lastRuling.rule ? ` · ${lastRuling.rule.number}, ${lastRuling.rule.title}` : ""}<span className="cr-hint"> · read the rule</span></summary>
              {lastRuling.rule && <>
                <blockquote>{lastRuling.rule.text.split("\n").map((l, i) => <p key={i}>{l}</p>)}</blockquote>
                <a href={lastRuling.rule.source} target="_blank" rel="noopener noreferrer" className="cr-hint">Federal Rules of Evidence, Legal Information Institute ↗</a>
              </>}
            </details>
          )}

          <div className="cr-row cr-under">
            {asking && <>
              <button type="button" className="cr-pill cr-glass" disabled={Boolean(busy)} onClick={passWitness}>Pass the witness</button>
              <button type="button" className="cr-pill cr-glass" disabled={Boolean(busy)} onClick={excuse}>Excuse {onStand?.name.split(" ")[0]}</button>
              {(file.evidence ?? []).length > 0 && <button type="button" className="cr-pill cr-glass" onClick={() => setViewer(file.evidence![0].id)}>Show an exhibit</button>}
            </>}
            <button type="button" className="cr-pill cr-glass" disabled={(!yourTurns && !askedAny) || Boolean(busy) || Boolean(pending)} onClick={() => void finish()}>Rest your case and ask for a ruling</button>
            {speaking && <button type="button" className="cr-pill cr-glass" onClick={hush}>Stop voice</button>}
            {clip && <a className="cr-pill cr-glass" href={clip.url} download={`${file.title.replace(/[^\w ]+/g, "")}.${clip.ext}`}>Download recording</a>}
            <label className="cr-toggle"><input type="checkbox" checked={voiceOn} onChange={(e) => { setVoiceOn(e.target.checked); if (!e.target.checked) hush(); }} /> Courtroom voices</label>
          </div>
          {error && <p role="alert" className="cr-error cr-glide">{error}</p>}
          {clip && !recording && <video className="cr-playback cr-glide" src={clip.url} controls aria-label="Your recording" />}

          {feedback && (
            <section className="cr-panel cr-feedback cr-glide" aria-label="The court's ruling">
              <h3 className="cr-panel-title">The court&apos;s ruling</h3>
              {feedback.ruling && <p className="cr-ruling">“{feedback.ruling}”</p>}
              {feedback.scores.map((s) => (
                <div key={s.area} className="cr-score">
                  <span>{s.area}</span>
                  <span className="cr-bar" aria-label={`${s.score} of 5`}><i style={{ width: `${s.score * 20}%` }} /></span>
                  <span className="cr-hint">{s.note}</span>
                </div>
              ))}
              {feedback.strengths.length > 0 && <><h3>What worked</h3><ul>{feedback.strengths.map((x) => <li key={x}>{x}</li>)}</ul></>}
              {feedback.improve.length > 0 && <><h3>Next time</h3><ul>{feedback.improve.map((x) => <li key={x}>{x} <button type="button" className="cr-link cr-inline" onClick={() => addAction(x)}>+ Add to actions</button></li>)}</ul></>}
              {feedback.missed.length > 0 && <><h3>Issues you didn&apos;t raise</h3><ul>{feedback.missed.map((x) => <li key={x}>{x}</li>)}</ul></>}
              {(feedback.incorrect ?? []).length > 0 && <><h3>Where the law was against you</h3><ul>{feedback.incorrect!.map((x) => <li key={x}>{x}</li>)}</ul></>}
              <p className="cr-hint">Practice feedback only. No score predicts a real court outcome.</p>
            </section>
          )}

          {notes2 && (
            <section className="cr-panel cr-replay cr-glide" aria-label="Performance replay">
              <div className="cr-panel-head">
                <h3 className="cr-panel-title">Replay</h3>
                <div className="cr-row">
                  <button type="button" className="cr-pill cr-glass" disabled={step <= 0} onClick={() => replayAt(step - 1)}>Previous</button>
                  <button type="button" className="cr-pill cr-glass" disabled={step >= trial.length - 1} onClick={() => replayAt(step + 1)}>{step < 0 ? "Start" : "Next"}</button>
                  {notes2.flags.size > 0 && <button type="button" className="cr-pill cr-glass" onClick={() => replayAt([...notes2.flags.keys()].find((k) => k > step) ?? [...notes2.flags.keys()][0])}>Next note</button>}
                </div>
              </div>
              <ol className="cr-replay-list">
                {trial.map((e, i) => {
                  const name = witnesses.find((w) => w.id === e.witness)?.name ?? "";
                  const who = e.who === "you" ? "You" : e.who === "defense" ? "Defense" : e.who === "judge" ? "Court" : name;
                  const flag = notes2.flags.get(i);
                  return (
                    <li key={i} className={`${step === i ? "at" : ""}${flag ? " flagged" : ""}`}>
                      <button type="button" onClick={() => replayAt(i)} aria-current={step === i}>
                        <span className="cr-who">{who} · {e.kind}</span>{e.text}
                        {flag && <span className="cr-flag">{flag}</span>}
                      </button>
                    </li>
                  );
                })}
              </ol>
              {notes2.missed.length > 0 && <><h3>Never used</h3><ul>{notes2.missed.map((x) => <li key={x}>{x}</li>)}</ul></>}
            </section>
          )}
        </div>

        <div className="cr-right">
          {menu && <div className="cr-scrim" aria-hidden onClick={() => setMenu(false)} />}
          <section id="cr-acts" className={`cr-panel cr-side cr-acts${menu ? " open" : ""}`} aria-label="Actions">
            <button type="button" className="cr-close" aria-label="Close actions" onClick={() => setMenu(false)}>×</button>
            <h3 className="cr-panel-title">Actions</h3>
            <ul className="cr-actions">
              {/* A finished action leaves the list once its letters have flown; it lives on as the symbol. */}
              {actions.filter((a) => !a.done || a.id === flight?.id).map((a) => (
                <li key={a.id} className={`cr-glide${a.done ? " done" : ""}${a.id === flight?.id ? " flown" : ""}${leaving.includes(a.id) ? " leaving" : ""}`}>
                  <button type="button" role="checkbox" aria-checked={a.done} aria-label={`Done: ${a.text}`} className="cr-check"
                    onClick={(e) => toggleAction(a, e.currentTarget.parentElement)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {a.done ? <img className="cr-tick-in" src="/figma/check.svg" alt="" width={9} height={9} /> : <i />}
                  </button>
                  <span><span className="cr-strike">{a.text}</span></span>
                  <button type="button" className="cr-x" aria-label={`Remove ${a.text}`} onClick={() => removeAction(a.id)}>×</button>
                </li>
              ))}
            </ul>
            <form onSubmit={(e) => { e.preventDefault(); addAction(newAction); setNewAction(""); }}>
              <input value={newAction} onChange={(e) => setNewAction(e.target.value)} placeholder="Add an action, press Return" aria-label="Add an action" className="cr-input" />
            </form>
          </section>

          <section className="cr-panel cr-side" aria-label="Notes">
            <h3 className="cr-panel-title">Notes</h3>
            {suggested.length > 0 && (
              <div className="cr-suggest cr-glide">
                <span className="cr-hint">Suggested by the debate</span>
                {suggested.map((s) => (
                  <button key={s} type="button" onClick={() => { addAction(s); setSuggested((cur) => cur.filter((x) => x !== s)); }}>+ {s}</button>
                ))}
              </div>
            )}
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Points to make, rules to look up, questions for the client…" aria-label="Notes" className="cr-input cr-notes" />
            <div className="cr-row">
              <button type="button" className="cr-pill cr-glass" onClick={() => { void navigator.clipboard?.writeText([...actions.map((a) => `${a.done ? "✓" : "•"} ${a.text}`), "", notes].join("\n")); setCopied(true); window.setTimeout(() => setCopied(false), 1500); }}>{copied ? "Copied" : "Copy"}</button>
            </div>
          </section>
        </div>
      </div>
      <EvidenceViewer file={file} open={viewer} onOpen={setViewer} onShow={asking ? showExhibit : undefined} witnessName={asking ? onStand?.name : undefined} />
    </div>
  );
}

// Layout follows the Figma frame "Desktop - 1" (1440 wide): the stage is a soft blob that fades into
// the page, the panels sit over its lower edge, and the controls use the glass pill / composer style.
const CSS = `
  /* Scrolling still works everywhere; the bars are hidden. */
  html, body, .cr-page *{ scrollbar-width:none; -ms-overflow-style:none; }
  html::-webkit-scrollbar, body::-webkit-scrollbar, .cr-page *::-webkit-scrollbar{ display:none; width:0; height:0; }
  .cr-page{ position:relative; max-width:1440px; margin:0 auto; padding-bottom:64px; color:#000; font-family:'Satoshi', system-ui, -apple-system, 'Segoe UI', sans-serif; }
  .cr-top{ position:relative; width:100%; aspect-ratio:1440 / 717; min-height:420px; }
  /* On a desktop screen the stage stops short of the fold, so the panels below peek into view. */
  @media (min-width: 761px){ .cr-top{ max-height:max(420px, calc(100dvh - 210px)); } }

  /* The stage: glow behind, then the shots seen through the blurred blob mask, with a white haze at the foot. */
  .cr-hero{ position:absolute; inset:0; pointer-events:none; }
  .cr-glow{ position:absolute; left:-6.597%; top:-19.526%; width:113.844%; height:153.08%; max-width:none; display:block; }
  .cr-masked{ position:absolute; left:-0.903%; top:-1.813%; width:101.875%; height:141.98%;
    -webkit-mask-image:url(/figma/stage-mask.svg); mask-image:url(/figma/stage-mask.svg);
    -webkit-mask-size:100% 100%; mask-size:100% 100%; -webkit-mask-repeat:no-repeat; mask-repeat:no-repeat; mask-mode:alpha; overflow:hidden; }
  .cr-fill{ position:absolute; left:3.749%; top:6.483%; width:90.35%; height:76.97%; }
  .cr-fill img{ position:absolute; inset:-0.13% 0; width:100%; height:100.26%; max-width:none; display:block; }
  .cr-shot{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; object-position:50% 30%; opacity:0; transform:scale(1.04); transition:opacity 700ms ease, transform 9s ease-out; }
  .cr-shot.on{ opacity:1; transform:scale(1.0); }
  .cr-haze{ position:absolute; left:-2.25%; top:78%; width:98.16%; height:77%; background:#fff; filter:blur(92px); }

  .cr-head{ position:absolute; top:18px; left:19px; right:28px; display:flex; justify-content:space-between; align-items:flex-start; gap:20px; flex-wrap:wrap; z-index:2; }
  .cr-title{ width:505px; max-width:100%; }
  .cr-title h1{ margin:0; font-size:35px; font-weight:400; line-height:normal; color:#000; }
  .cr-title p{ margin:0; font-size:14px; font-weight:700; line-height:normal; }
  .cr-cams{ display:flex; align-items:center; padding-left:15px; }

  /* The glass recipe from the Figma "Glass" components: tint, inner bevel, white rim. */
  .cr-glass{ background:linear-gradient(180deg, rgba(217,217,217,0.23) 0%, rgba(236,236,236,0.38) 34%, rgba(236,236,236,0.3) 85%, rgba(255,255,255,0.75) 100%), rgba(255,255,255,0.16) !important;
    border:1px solid rgba(255,255,255,0.95) !important;
    box-shadow:0 5px 13px rgba(106,106,106,0.1), inset 0 -3px 7px rgba(255,255,255,0.92), inset 0 2px 7px rgba(71,71,71,0.05); }

  .cr-sigil{ display:none; position:absolute; top:0; left:0; z-index:3; padding:0; border:0; border-radius:50%; background:transparent; cursor:pointer; }
  .cr-sigil:hover{ background:rgba(255,255,255,.12); box-shadow:0 0 0 1px rgba(20,16,12,.28); }
  .cr-sigil:focus-visible{ outline:2px solid currentColor; outline-offset:2px; }
  .cr-overlay{ position:absolute; left:5.556%; width:min(1245px, 86.46%); bottom:15px; display:flex; justify-content:space-between; align-items:flex-end; gap:16px; z-index:2; }
  .cr-status{ min-width:0; }
  .cr-chip{ display:inline-flex; align-items:center; gap:8px; padding:8px 14px; border-radius:24px; font-size:13px; font-weight:500; color:#4c4c4c; }
  .cr-eq{ display:inline-flex; gap:2px; align-items:flex-end; height:12px; }
  .cr-eq i{ width:3px; background:#4c4c4c; border-radius:1px; animation:cr-eq 0.9s ease-in-out infinite; }
  .cr-eq i:nth-child(2){ animation-delay:0.15s } .cr-eq i:nth-child(3){ animation-delay:0.3s }
  @keyframes cr-eq{ 0%,100%{ height:3px } 50%{ height:12px } }

  .cr-pip{ position:relative; width:275px; height:181px; flex:none; border-radius:12px; overflow:hidden; background:rgba(217,217,217,0.2); box-shadow:0 4px 12px rgba(0,0,0,0.25); }
  .cr-pip-empty{ width:100%; height:100%; border:none; background:none; padding:17px 94px 10px; display:flex; align-items:center; justify-content:center; cursor:pointer; }
  .cr-pip-empty img{ display:block; max-height:100%; width:auto; }
  .cr-pip video{ width:100%; height:100%; object-fit:cover; transform:scaleX(-1); display:block; }
  .cr-pip-bar{ position:absolute; left:8px; right:8px; bottom:8px; display:flex; gap:6px; justify-content:flex-end; }
  .cr-rec{ position:absolute; top:8px; left:8px; padding:2px 8px; border-radius:999px; background:rgba(255,255,255,0.75); color:#c62f28; font-size:11px; font-weight:700; letter-spacing:0.05em; }

  .cr-pill{ display:inline-flex; align-items:center; justify-content:center; min-height:34px; padding:0 11px; border-radius:24px; font:inherit; font-size:13px; font-weight:500; color:#4c4c4c; cursor:pointer; text-decoration:none; white-space:nowrap; }
  .cr-pill:disabled{ opacity:0.5; cursor:default; }
  .cr-strong{ min-height:48px; font-size:14px; font-weight:700; color:#1b1b1b; }

  /* Panels */
  .cr-grid{ position:relative; z-index:1; margin-left:5.556%; width:min(1245px, calc(100% - 40px)); display:grid; grid-template-columns:337px minmax(0, 507px) 337px; justify-content:space-between; column-gap:32px; align-items:start; }
  .cr-setup-grid{ position:relative; z-index:1; margin-left:5.556%; width:min(1245px, calc(100% - 40px)); display:flex; flex-direction:column; gap:15px; }
  .cr-panel{ position:relative; background:rgba(217,217,217,0.2); border-radius:10px; box-shadow:0 2px 6px rgba(0,0,0,0.25); padding:13px 22px; box-sizing:border-box; min-width:0; font-size:12px; line-height:normal; color:#000; }
  .cr-panel h2{ margin:0; font-size:18px; font-weight:700; }
  .cr-panel h3{ margin:0; font-size:12px; font-weight:700; }
  .cr-panel .cr-panel-title{ font-size:14px; font-weight:700; margin-bottom:8px; }
  .cr-panel p{ margin:0; }
  .cr-panel ul{ margin:0; padding-left:18px; list-style:disc; }
  .cr-panel ol{ margin:0; padding-left:18px; list-style:decimal; }
  .cr-panel b{ font-weight:700; }
  .cr-panel a{ color:inherit; text-decoration:underline; }
  .cr-file{ height:596px; overflow:auto; }
  .cr-file h2{ margin-top:4px; }
  .cr-link{ display:block; border:none; background:none; padding:0; font:inherit; font-size:12px; color:#000; cursor:pointer; text-align:left; }
  .cr-link:hover{ text-decoration:underline; }
  .cr-inline{ display:inline; color:#625e5b; }

  .cr-middle{ display:flex; flex-direction:column; min-width:0; }
  .cr-transcript-panel{ height:231px; display:flex; flex-direction:column; padding:15px 45px 12px 16px; border-radius:8px; box-shadow:0 4px 5.3px -2px rgba(0,0,0,0.09); }
  .cr-transcript-panel .cr-panel-title{ font-weight:500; margin-bottom:10px; }
  .cr-transcript{ flex:1; overflow:auto; display:flex; flex-direction:column; gap:10px; }
  .cr-turn{ display:block; text-align:left; border:none; background:none; padding:0; font:inherit; font-size:12px; line-height:normal; color:#000; cursor:pointer; white-space:pre-wrap; }
  .cr-turn.you{ color:#4c4c4c; }
  .cr-who{ display:block; font-size:10px; font-weight:500; color:#625e5b; letter-spacing:0.04em; text-transform:uppercase; margin-bottom:2px; }

  .cr-composer{ position:relative; margin-top:67px; height:111px; border-radius:12px; display:flex; align-items:center; justify-content:flex-end; padding:0 18px 0 28px; box-sizing:border-box; }
  .cr-composer textarea{ position:absolute; left:16px; right:128px; top:14px; bottom:14px; border:none; background:none; resize:none; outline:none; font:inherit; font-size:14px; line-height:20px; color:#1b1b1b; padding:26px 0 0; box-sizing:border-box; }
  .cr-composer textarea::placeholder{ color:#625e5b; }
  .cr-trailing{ position:relative; display:flex; align-items:center; gap:16px; }
  .cr-icon{ width:24px; height:24px; padding:0; border:none; background:none; cursor:pointer; border-radius:6px; }
  .cr-icon img, .cr-send img{ display:block; }
  .cr-icon.on{ outline:2px solid #c62f28; outline-offset:4px; }
  .cr-send{ width:52px; height:52px; border-radius:26px; border:none; background:rgba(223,222,220,0.74); display:flex; align-items:center; justify-content:center; cursor:pointer; padding:0; }
  .cr-send:disabled{ cursor:default; opacity:0.6; }
  .cr-under{ margin-top:14px; }
  .cr-playback{ margin-top:12px; width:100%; border-radius:10px; background:#000; }
  .cr-feedback{ margin-top:15px; }
  .cr-feedback h3{ margin-top:10px; }
  .cr-ruling{ font-size:14px; font-style:italic; margin-bottom:8px !important; }
  .cr-score{ display:grid; grid-template-columns:150px 90px 1fr; gap:10px; align-items:center; padding:4px 0; }
  .cr-bar{ height:6px; border-radius:999px; background:rgba(0,0,0,0.08); overflow:hidden; }
  .cr-bar i{ display:block; height:100%; border-radius:999px; background:#4c4c4c; }

  .cr-right{ display:flex; flex-direction:column; gap:15px; }
  .cr-side{ height:409px; overflow:auto; display:flex; flex-direction:column; }
  .cr-actions{ list-style:none !important; padding:0 !important; margin:0 0 0 -13px !important; display:flex; flex-direction:column; gap:15px; }
  .cr-actions li{ display:flex; align-items:flex-start; gap:4px; }
  .cr-actions li > span{ flex:1; }
  /* The strike glides across the text instead of appearing at once. */
  .cr-strike{ background:linear-gradient(currentColor, currentColor) no-repeat 0 58% / 0% 1px; -webkit-box-decoration-break:clone; box-decoration-break:clone; transition:background-size 380ms cubic-bezier(.22,1,.36,1); }
  .cr-actions li.done .cr-strike{ background-size:100% 1px; }
  /* the flying overlay draws these letters now */
  .cr-actions li.flown .cr-strike{ visibility:hidden; }
  .cr-tick-in{ animation:cr-tick 320ms cubic-bezier(.22,1,.36,1) both; }
  @keyframes cr-tick{ from{ opacity:0; transform:scale(0.4); filter:blur(2px); } to{ opacity:1; transform:none; filter:none; } }
  .cr-actions li.leaving{ animation:cr-glide-out 240ms cubic-bezier(.5,0,.75,0) both; pointer-events:none; }
  @keyframes cr-glide-out{ from{ opacity:1; transform:none; } to{ opacity:0; transform:translateY(-6px) scale(0.98, 0.7); filter:blur(4px); } }
  .cr-check{ flex:none; width:9px; height:9px; margin-top:3px; padding:0; border:none; background:none; cursor:pointer; position:relative; }
  .cr-check::after{ content:""; position:absolute; inset:-8px; }
  .cr-check img{ display:block; }
  .cr-check i{ display:block; width:9px; height:9px; box-sizing:border-box; border-radius:2px; background:rgba(217,217,217,0.2); border:0.2px solid #fff; box-shadow:0 0 0 0.5px rgba(0,0,0,0.25); }
  .cr-x{ flex:none; border:none; background:none; width:20px; height:16px; padding:0; color:#625e5b; cursor:pointer; font-size:14px; line-height:1; opacity:0; }
  .cr-actions li:hover .cr-x, .cr-x:focus-visible{ opacity:1; }
  .cr-input{ font:inherit; font-size:12px; color:#000; border:none; border-bottom:1px solid rgba(0,0,0,0.12); background:none; padding:6px 0; outline:none; width:100%; box-sizing:border-box; margin-top:14px; }
  .cr-notes{ flex:1; resize:none; border:none; margin-top:0; line-height:normal; }
  .cr-suggest{ display:flex; flex-direction:column; gap:6px; margin-bottom:10px; }
  .cr-suggest button{ text-align:left; border:none; background:none; padding:0; font:inherit; font-size:12px; color:#4c4c4c; cursor:pointer; }

  .cr-row{ display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
  .cr-hint{ font-size:12px; color:#625e5b; }
  .cr-error{ margin:10px 0 0; color:#b3261e; font-size:13px; }
  .cr-toggle{ display:inline-flex; align-items:center; gap:6px; font-size:12px; color:#4c4c4c; margin-left:auto; }
  .cr-toggle input{ accent-color:#4c4c4c; }

  /* The trial */
  .cr-panel-head{ display:flex; justify-content:space-between; align-items:center; gap:10px; margin-bottom:8px; }
  .cr-panel-head .cr-panel-title{ margin-bottom:0 !important; }
  .cr-mini{ font-size:11px; }
  .cr-file h3{ margin-top:12px; }
  .cr-people{ list-style:none !important; padding-left:0 !important; display:flex; flex-direction:column; gap:7px; margin-top:4px !important; }
  .cr-people li{ display:flex; flex-direction:column; gap:2px; }
  .cr-people summary{ cursor:pointer; list-style:none; }
  .cr-people summary::-webkit-details-marker{ display:none; }
  .cr-people .cr-link:disabled{ color:#9a9592; cursor:default; text-decoration:none; }
  .cr-statement{ margin:4px 0 2px !important; padding-left:10px; border-left:2px solid rgba(0,0,0,0.12); color:#4c4c4c; font-style:italic; }
  .cr-timeline li.disputed{ color:#8a3b12; }
  .cr-event{ margin:0; font-size:11px; color:#625e5b; text-align:center; }
  .cr-turn.k-objection{ font-weight:700; }
  .cr-turn.k-ruling.sustained .cr-who{ color:#2f6b3a; }
  .cr-turn.k-ruling.overruled .cr-who{ color:#b3261e; }
  .cr-objection{ margin-top:14px; border-radius:12px; padding:12px 16px; display:flex; flex-direction:column; gap:8px; align-items:flex-start; font-size:12px; }
  .cr-objection p{ margin:0; }
  .cr-grounds{ display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
  .cr-ground{ border:1px solid rgba(255,255,255,0.95); background:rgba(255,255,255,0.55); border-radius:14px; padding:5px 10px; font:inherit; font-size:11px; color:#1b1b1b; cursor:pointer; }
  .cr-ground:hover{ background:#fff; }
  .cr-composer{ margin-top:14px; }
  .cr-transcript-panel + .cr-composer{ margin-top:67px; }
  .cr-rulecard{ margin-top:12px; font-size:12px; background:rgba(255,255,255,0.5); border:1px solid rgba(255,255,255,0.95); border-radius:10px; padding:9px 14px; }
  .cr-rulecard summary b{ color:#b3261e; }
  .cr-rulecard.sustained summary b{ color:#2f6b3a; }
  .cr-rulecard summary{ cursor:pointer; }
  .cr-rulecard blockquote{ margin:8px 0; padding:0; font-family:Georgia, 'Times New Roman', serif; font-size:12px; line-height:1.5; }
  .cr-rulecard blockquote p{ margin:0 0 4px; }
  .cr-replay{ margin-top:15px; }
  .cr-replay-list{ list-style:none !important; padding:0 !important; max-height:320px; overflow:auto; display:flex; flex-direction:column; gap:4px; }
  .cr-replay-list button{ display:block; width:100%; text-align:left; border:none; background:none; border-radius:8px; padding:6px 8px; font:inherit; font-size:12px; color:#1b1b1b; cursor:pointer; }
  .cr-replay-list li.at button{ background:rgba(255,255,255,0.7); box-shadow:0 1px 4px rgba(0,0,0,0.08); }
  .cr-flag{ display:block; margin-top:3px; font-size:11px; font-weight:700; color:#8a4a10; }

  /* Setup form */
  .cr-setup h2, .cr-setup-grid h2{ margin-bottom:12px; }
  .cr-form{ display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:14px; }
  .cr-wide{ grid-column:1 / -1; }
  .cr-field{ display:flex; flex-direction:column; gap:6px; font-size:12px; font-weight:500; color:#4c4c4c; min-width:0; }
  .cr-field select, .cr-field textarea{ font:inherit; font-size:14px; font-weight:400; color:#1b1b1b; border:1px solid rgba(255,255,255,0.95); border-radius:10px; background:rgba(255,255,255,0.45); padding:9px 12px; outline:none; resize:vertical; box-sizing:border-box; width:100%; }
  .cr-seg{ align-self:flex-start; margin-left:15px; }
  .cr-recent{ display:grid; grid-template-columns:repeat(auto-fill, minmax(240px, 1fr)); gap:10px; }
  .cr-recent button{ display:flex; flex-direction:column; gap:3px; align-items:flex-start; text-align:left; border:1px solid rgba(255,255,255,0.95); border-radius:10px; padding:12px 14px; background:rgba(255,255,255,0.35); cursor:pointer; font:inherit; color:#000; }
  .cr-recent-title{ font-size:14px; font-weight:700; }

  /* !important: the press effect sets position:relative, which would pull the button out from under the cursor and eat the click. */
  .cr-theme{ position:fixed !important; left:12px; bottom:12px; z-index:60 !important; backdrop-filter:blur(12px); }

  /* Night: the same page after dark. */
  .cr-page{ transition:color 500ms ease; }
  .cr-page.night, .cr-page.night .cr-title h1, .cr-page.night .cr-panel, .cr-page.night .cr-link, .cr-page.night .cr-turn, .cr-page.night .cr-input, .cr-page.night .cr-recent button, .cr-page.night .cr-replay-list button{ color:#ece8e0; }
  .cr-page.night .cr-who, .cr-page.night .cr-hint, .cr-page.night .cr-inline, .cr-page.night .cr-event, .cr-page.night .cr-x, .cr-page.night .cr-turn.you, .cr-page.night .cr-field, .cr-page.night .cr-toggle, .cr-page.night .cr-suggest button, .cr-page.night .cr-statement, .cr-page.night .cr-composer textarea::placeholder{ color:#aaa49a; }
  .cr-page.night .cr-pill, .cr-page.night .cr-chip, .cr-page.night .cr-strong, .cr-page.night .cr-composer textarea, .cr-page.night .cr-ground, .cr-page.night .lg-opt{ color:#ece8e0; }
  .cr-page.night .cr-panel{ background:rgba(255,255,255,0.05); box-shadow:0 2px 10px rgba(0,0,0,0.55); }
  .cr-page.night .cr-glass, .cr-page.night .lg-pill:not(.lifted) .lg-glass{ background:rgba(40,44,56,0.62) !important; border:1px solid rgba(255,255,255,0.14) !important; box-shadow:0 5px 13px rgba(0,0,0,0.35), inset 0 1px 3px rgba(255,255,255,0.08); }
  .cr-page.night .cr-field select, .cr-page.night .cr-field textarea{ color:#ece8e0; background:rgba(255,255,255,0.07); border-color:rgba(255,255,255,0.14); }
  .cr-page.night option{ background:#1b1e27; color:#ece8e0; }
  .cr-page.night .cr-recent button, .cr-page.night .cr-ground, .cr-page.night .cr-rulecard, .cr-page.night .cr-replay-list li.at button{ background:rgba(255,255,255,0.07); border-color:rgba(255,255,255,0.14); }
  .cr-page.night .cr-input{ border-bottom-color:rgba(255,255,255,0.18); }
  .cr-page.night .cr-notes{ border:none; }
  .cr-page.night .cr-send{ background:rgba(255,255,255,0.16); }
  .cr-page.night .cr-icon img, .cr-page.night .cr-send img, .cr-page.night .cr-check img{ filter:invert(1) brightness(0.95); }
  .cr-page.night .cr-eq i, .cr-page.night .cr-bar i{ background:#e4c58a; }
  .cr-page.night .cr-bar{ background:rgba(255,255,255,0.12); }
  .cr-page.night .cr-error{ color:#ff9d94; }
  .cr-page.night .cr-timeline li.disputed, .cr-page.night .cr-flag{ color:#f0a56c; }
  .cr-page.night .cr-glow{ opacity:0.08; }
  .cr-page.night .cr-fill, .cr-page.night .cr-shot{ filter:brightness(0.28) saturate(0.8); }
  .cr-haze{ transition:background 600ms ease; }
  .cr-page.night .cr-haze{ background:#0e1016; }
  .cr-page.night [role="dialog"]{ color:#1b1b1b; }
  .cr-page.night .gs-button{ color:#ece8e0; background:rgba(255,255,255,0.07); border-color:rgba(255,255,255,0.14); }
  .cr-page.night .gs-chev{ color:#aaa49a; }
  .cr-page.night .gs-pop{ background:#1d212c; border-color:rgba(255,255,255,0.14); }
  .cr-page.night .gs-hi{ background:rgba(255,255,255,0.1); box-shadow:none; }
  .cr-page.night .gs-root .gs-opt{ color:#c9c5be; }
  .cr-page.night .gs-root .gs-opt.act, .cr-page.night .gs-root .gs-opt.sel, .cr-page.night .gs-tick{ color:#fff; }

  .cr-page button:focus-visible, .cr-page a:focus-visible, .cr-field select:focus-visible, .cr-field textarea:focus-visible, .cr-input:focus-visible{ outline:2px solid #4c4c4c; outline-offset:2px; }
  /* Anything that pops in glides out of the edge above it: grows down, sharpens, settles. No bounce. */
  .cr-glide{ transform-origin:50% 0; animation:cr-glide 460ms cubic-bezier(.22,1,.36,1) both; }
  @keyframes cr-glide{ 0%{ opacity:0; transform:translateY(-8px) scale(0.98, 0.7); filter:blur(6px); } 55%{ opacity:1; filter:blur(0); } 100%{ opacity:1; transform:none; filter:none; } }
  /* The camera card rises out of its bottom edge instead, since it sits on top of the panels. */
  .cr-glide-up{ transform-origin:50% 100%; animation:cr-glide-up 520ms cubic-bezier(.22,1,.36,1) both; }
  .cr-pip-bar.cr-glide-up{ animation-delay:120ms; }
  @keyframes cr-glide-up{ 0%{ opacity:0; transform:translateY(10px) scale(0.96, 0.7); filter:blur(6px); } 55%{ opacity:1; filter:blur(0); } 100%{ opacity:1; transform:none; filter:none; } }
  @media (prefers-reduced-motion: reduce){ .cr-glide, .cr-glide-up, .cr-tick-in, .cr-actions li.leaving{ animation-duration:1ms; animation-delay:0ms; } .cr-strike{ transition:none; } }
  @media (prefers-reduced-motion: reduce){ .cr-shot{ transition:opacity 200ms linear; transform:none !important; } .cr-eq i{ animation:none; height:8px; } }
  @media (max-width: 1240px){
    .cr-grid{ grid-template-columns:minmax(0, 1fr) minmax(0, 1fr); row-gap:15px; }
    .cr-middle{ grid-column:1 / -1; grid-row:1; }
    .cr-file{ height:auto; max-height:596px; }
  }
  /* nothing may push the page sideways */
  .cr-page{ overflow-x:clip; }
  html, body{ overflow-x:hidden; overscroll-behavior-x:none; }

  .cr-burger, .cr-scrim, .cr-close{ display:none; }

  @media (max-width: 760px){
    html, body{ width:100%; max-width:100%; touch-action:pan-y pinch-zoom; }
    .cr-title{ padding-right:52px; box-sizing:border-box; }
    .cr-burger{ display:flex; flex-direction:column; justify-content:center; align-items:center; gap:4px; position:fixed; top:14px; right:12px; z-index:59; width:42px; height:42px; padding:0; border-radius:50%; border:1px solid rgba(0,0,0,.08); background:rgba(255,255,255,.85); backdrop-filter:blur(12px); cursor:pointer; }
    .cr-burger i{ display:block; width:18px; height:2px; border-radius:2px; background:#1b1b1b; }
    .cr-burger b{ position:absolute; top:-3px; right:-3px; min-width:17px; height:17px; border-radius:9px; background:#1b1b1b; color:#fff; font-size:10px; line-height:17px; font-weight:500; }
    .cr-grid.menu-open{ z-index:80; }
    .cr-scrim{ display:block; position:fixed; inset:0; z-index:69; background:rgba(0,0,0,.35); touch-action:none; }
    .cr-acts{ position:fixed !important; top:0; right:0; bottom:0; z-index:70; width:min(320px, 86vw); height:auto !important; margin:0 !important; box-sizing:border-box; border-radius:18px 0 0 18px !important; background:#f4f4f3 !important; overscroll-behavior:contain; transform:translateX(105%); visibility:hidden; transition:transform 260ms ease, visibility 0s 260ms; }
    .cr-acts.open{ transform:none; visibility:visible; transition:transform 260ms ease; }
    .cr-close{ display:block; position:absolute; top:10px; right:12px; width:34px; height:34px; border:none; background:none; font-size:22px; color:inherit; cursor:pointer; }
    .cr-page.night .cr-burger{ background:rgba(30,33,42,.85); border-color:rgba(255,255,255,.14); }
    .cr-page.night .cr-burger i{ background:#f2efe8; }
    .cr-page.night .cr-burger b{ background:#f2efe8; color:#12141a; }
    .cr-page.night .cr-acts{ background:#181b23 !important; }
    .cr-grid{ grid-template-columns:minmax(0, 1fr); margin-left:20px; }
    .cr-setup-grid{ margin-left:20px; }
    .cr-form{ grid-template-columns:1fr; }
    .cr-overlay{ left:20px; width:calc(100% - 40px); }
    .cr-pip{ width:160px; height:105px; }
    .cr-pip-empty{ padding:10px; }
    /* Smaller controls on phones */
    .cr-pill{ min-height:28px; padding:0 8px; font-size:12px; border-radius:16px; }
    .cr-strong{ min-height:38px; font-size:13px; }
    .cr-chip{ padding:5px 10px; font-size:11px; gap:6px; border-radius:16px; }
    .cr-head{ left:14px; right:14px; }
    .cr-cams{ padding-left:8px; max-width:100%; }
    .cr-cams .lg-track{ gap:8px; }
    .cr-cams .lg-opt{ padding:0 8px; margin:0 -8px; font-size:11px; height:30px; }
    .cr-title h1{ font-size:28px; }
    .cr-title p{ font-size:12px; }
    .cr-composer{ height:84px; padding:0 12px 0 16px; }
    .cr-transcript-panel + .cr-composer{ margin-top:20px; }
    .cr-composer textarea{ left:12px; right:96px; padding-top:16px; font-size:13px; }
    .cr-trailing{ gap:10px; }
    .cr-send{ width:40px; height:40px; }
    .cr-ground{ padding:4px 8px; font-size:10px; }
    .cr-transcript-panel{ padding:12px 14px 10px; }
    .cr-score{ grid-template-columns:1fr 90px; } .cr-score .cr-hint{ grid-column:1 / -1; }
  }
`;
