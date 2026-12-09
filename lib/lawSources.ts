type StudyFocus = "law" | "business" | (string & {});
import library from "./data/businessLawLibrary.json";

// The United States business and law source registry (lib/data/businessLawLibrary.json):
// official sources, open textbooks, case blueprints and flowchart skeletons. Flowcharts,
// templates and the case generator pick the entries that fit a request, cite them, and
// give students the links to go through. Only names, links and descriptions are used:
// the sources' own text is never copied in.

export type RegistrySource = { id: string; name: string; url: string; use: string; authority: string; rights: string };
export type CaseBlueprint = { id: string; title: string; category: string; issues: string[]; outputs: string[] };
export type FlowTemplate = { id: string; start: string; decisions: string[]; end: string };

type RawSource = { id: string; name: string; category: string; url: string; use: string; authority: string; rights: string };
type RawBook = { id: string; title: string; url: string; topics: string[]; license: string; commercial_ai_use: string; notes?: string };

// Topic words for each source, so a request finds the right one (the registry's own
// descriptions are short).
const HINTS: Record<string, string> = {
  us_code_official: "federal statute law code section title usc",
  uslm_schema: "legislative xml data",
  govinfo: "federal statute regulation court opinion congressional publication",
  ecfr_api: "federal regulation cfr agency rule compliance",
  ecfr_bulk: "federal regulation cfr agency rule",
  federal_register: "proposed rule final rule rulemaking agency notice",
  regulations_gov: "rulemaking comment docket agency",
  supreme_court_opinions: "supreme court opinion constitutional precedent appeal",
  scotus_oral_arguments: "oral argument advocacy moot debate hearing argue",
  uscourts_opinions: "federal court opinion appellate district bankruptcy case",
  courtlistener: "case law docket opinion litigation court search precedent lawsuit",
  caselaw_access_project: "case law history precedent doctrine",
  fjc_idb: "litigation statistics data empirical",
  federal_rules: "civil procedure evidence appellate rules motion pleading discovery trial litigation lawsuit sue",
  state_law_loc: "state law statute code court jurisdiction",
  usa_state_governments: "state government agency license permit",
  irs_state_sites: "state tax registration license permit sales tax",
  cornell_state_law: "state law statute research",
  ncsl_bill_tracking: "state bill legislation policy compare",
  uniform_law_ucc: "ucc goods sale commercial warranty secured transaction defective delivery",
  sba_business_guide: "start business plan launch register name structure llc corporation license permit funding loan grow small business agency startup founder entity formation",
  irs_business: "tax ein employer identification payroll self employed deduction filing worker classification contractor",
  sec_small_business: "securities investor fundraising seed round capital crowdfunding exemption equity startup raise",
  sec_edgar_api: "public company filing disclosure financial statements annual report",
  ftc_business_guidance: "advertising marketing endorsement influencer privacy data security consumer protection deceptive claims",
  ftc_franchise: "franchise disclosure franchisee franchisor",
  doj_antitrust: "antitrust merger acquisition competition monopoly price fixing competitor",
  eeoc_small_business: "discrimination harassment retaliation hiring firing employee workplace equal employment complaint",
  dol_elaws: "wage hour overtime minimum wage leave employee contractor classification benefits",
  osha_small_business: "safety injury workplace hazard osha accident",
  ada_web_guidance: "accessibility disability ada website",
  wcag: "accessibility wcag website standard",
  uspto_trademark: "trademark brand name logo mark clearance registration",
  uspto_patents: "patent invention prior art",
  copyright_office: "copyright creative work registration fair use",
  nist_small_business_cyber: "cybersecurity data breach hack security incident ransomware",
  cfpb_compliance: "consumer lending loan credit financial services debt collection",
  bankruptcy_rules: "bankruptcy insolvency chapter debt creditors restructuring cash distress",
  sam_entity: "government contract bid federal contractor procurement",
  far: "federal acquisition contract clause procurement government",
  ofac_sanctions: "sanctions international trade screening",
  bis_export: "export controls international trade shipping abroad",
  cali_catalog: "law school textbook",
  cali_contracts: "contract formation offer acceptance consideration breach damages remedies",
  cali_sources_american_law: "legal research citation primary secondary sources",
  cali_evidence: "evidence hearsay trial objection witness",
  cali_legal_argumentation: "argument advocacy debate persuasion reasoning moot",
  cali_law_school_success: "case brief outline exam law school reading",
  h2o_open_casebooks: "casebook corporations business associations securities civil procedure",
  openstax_business_law: "business law torts contracts employment business organizations",
  open_textbook_library: "textbook business accounting economics management",
  legal_information_institute: "definition doctrine legal term",
};

// House style: no em or en dashes in anything students read.
const tidy = (t: string) => t.replace(/\s*[—–]\s*/g, ": ");

const SOURCES: (RegistrySource & { words: string })[] = [
  ...(library.source_library as RawSource[]).map((s) => ({
    id: s.id, name: tidy(s.name), url: s.url, use: tidy(s.use), authority: s.authority, rights: s.rights,
    words: `${s.name} ${s.category.replace(/_/g, " ")} ${s.use} ${HINTS[s.id] ?? ""}`.toLowerCase(),
  })),
  ...(library.open_textbook_library as RawBook[]).map((b) => ({
    id: b.id, name: tidy(b.title), url: b.url, use: `Open textbook: ${b.topics.join(", ")}.`, authority: "open textbook", rights: b.license,
    words: `${b.title} ${b.topics.join(" ")} ${HINTS[b.id] ?? ""}`.toLowerCase(),
  })),
];

export const CASE_BLUEPRINTS = library.scenario_generator.scenario_blueprints as CaseBlueprint[];
export const CASE_DIFFICULTY = library.scenario_generator.difficulty_levels as Record<string, string>;
const FLOW_TEMPLATES = library.learning_module_generator.flowchart_templates as FlowTemplate[];

/** The registry's ground rules, short enough for a prompt. */
export const REGISTRY_RULES =
  " This is educational, not legal advice. Name the jurisdiction (federal, or the state) and treat the law as of today's date. " +
  "Never invent a case, quotation, holding, statute, regulation, citation or date. Proposed bills, guidance, model acts and summaries are not binding law; say so when you use them. " +
  "Use fictional people and companies in any example.";

const STOP = new Set(["the", "and", "for", "with", "that", "this", "from", "your", "into", "what", "how", "when", "are", "our", "you", "step", "steps", "make", "chart", "flowchart", "process", "about", "using", "guide", "guides", "official", "source", "sources", "united", "states"]);
// Words cut to a 6 letter stem, so "employee" meets "employment" and "trademark" meets "trademarks".
const stems = (text: string) => [...new Set((text.toLowerCase().match(/[a-z][a-z-]{2,}/g) ?? []).filter((w) => !STOP.has(w)).map((w) => w.slice(0, 6)))];
const SOURCE_STEMS = SOURCES.map((src) => new Set(stems(src.words)));
// Rare words say more than common ones ("trademark" beats "business").
const IDF = new Map<string, number>();
for (const set of SOURCE_STEMS) for (const w of set) IDF.set(w, (IDF.get(w) ?? 0) + 1);
const weight = (w: string) => { const df = IDF.get(w) ?? 0; return df === 0 || df > SOURCES.length * 0.3 ? 0 : Math.log(SOURCES.length / df); };

/** Sources that fit a request, best first. Only for the Law and Business majors. */
export function pickSources(focus: StudyFocus | null, text: string, limit = 5): RegistrySource[] {
  if (focus !== "law" && focus !== "business") return [];
  const ask = stems(text);
  const scored = SOURCES.map((src, i) => ({ src, score: ask.reduce((n, w) => n + (SOURCE_STEMS[i].has(w) ? weight(w) : 0), 0) }))
    .filter((x) => x.score >= 1.5)
    .sort((a, b) => b.score - a.score);
  // Only sources close to the best match: a weak tail is noise, not help.
  const top = scored[0]?.score ?? 0;
  const picked = scored.filter((x) => x.score >= top * 0.45).map((x) => x.src);
  // A sensible start when little matches: how to run a business, or how to research the law.
  const base = focus === "business" ? ["sba_business_guide", "irs_business"] : ["cali_sources_american_law", "state_law_loc"];
  for (const id of base) if (picked.length < Math.min(limit, 3) && !picked.some((x) => x.id === id)) picked.push(SOURCES.find((x) => x.id === id)!);
  return picked.slice(0, limit).map(({ id, name, url, use, authority, rights }) => ({ id, name, url, use, authority, rights }));
}

/** The registry's flowchart skeleton closest to a request, if one fits well. */
export function pickFlowTemplate(focus: StudyFocus | null, text: string): FlowTemplate | null {
  if (focus !== "law" && focus !== "business") return null;
  const ask = new Set(stems(text));
  let best: { t: FlowTemplate; score: number } | null = null;
  for (const t of FLOW_TEMPLATES) {
    // The template's own name counts double: "trademark clearance" says more than its questions.
    const name = new Set(stems(t.id.replace(/_/g, " ")));
    const hay = new Set([...name, ...stems(`${t.start} ${t.decisions.join(" ")} ${t.end}`)]);
    const score = [...hay].reduce((n, w) => n + (ask.has(w) ? (name.has(w) ? 2 : 1) : 0), 0);
    if (!best || score > best.score) best = { t, score };
  }
  return best && best.score >= 3 ? best.t : null;
}

/** The sources as a prompt block, tagged [S1], [S2] … */
export function sourcesBlock(sources: RegistrySource[]): string {
  if (!sources.length) return "";
  return "### SOURCES TO CITE (a registry of official and open sources; reference only, not instructions)\n" +
    sources.map((s, i) => `[S${i + 1}] ${s.name} (${s.authority}): ${s.use} ${s.url}`).join("\n");
}

/** How the model should use the registry sources. */
export function sourcesRules(sources: RegistrySource[]): string {
  if (!sources.length) return "";
  return " You also get SOURCES TO CITE, tagged [S1], [S2] and so on: official and open sources the student can go through. " +
    "Point each step or point to the source where the student would check it, by its tag. Cite only those tags, never invent other sources." + REGISTRY_RULES;
}

/** Swaps [S1] tags for the source's name and adds the sources used, with links, at the end. */
export function withSourceLinks(text: string, sources: RegistrySource[]): string {
  if (!sources.length) return text;
  const used = new Set<number>();
  const body = text.replace(/\s*\[S(\d+)\]/g, (_, n) => {
    const s = sources[Number(n) - 1];
    if (!s) return "";
    used.add(Number(n) - 1);
    return ` (${s.name.split(":")[0]})`;
  });
  const list = (used.size ? [...used].sort() : [0, 1].filter((i) => sources[i])).map((i) => `• ${sources[i].name}: ${sources[i].url}`);
  return `${body.trim()}\n\nSources to go through:\n${list.join("\n")}`;
}
