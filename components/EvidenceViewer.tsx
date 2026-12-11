"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { CaseFile, Evidence } from "@/lib/caseFile";
import { OfficeScene } from "@/components/OfficeScene";
import { EvidenceFolder, FOLDER_COVER } from "@/components/EvidenceFolder";

// The exhibits of a case. Papers (documents, contracts, emails, records) read as pages;
// photos and objects open the 3D office framed on where they were found. "The office"
// lets the student walk the whole scene and find each exhibit's marker.
// Opening an exhibit starts with the tied folder coming undone; then the exhibit tabs slide out from
// the side and the chosen exhibit comes up as a page marked with its number.

type Props = {
  file: CaseFile;
  /** An exhibit id, "scene" for the walk-through, or null when closed. */
  open: string | null;
  onOpen: (id: string | null) => void;
  /** While a witness is on the stand: put this exhibit in front of them. */
  onShow?: (e: Evidence) => void;
  witnessName?: string;
};

const KIND: Record<Evidence["kind"], string> = { document: "Document", contract: "Contract", email: "Email", photo: "Photo", record: "Record", object: "Object" };
const SPOT: Record<string, string> = { desk: "the desk", laptop: "the laptop", filing_cabinet: "the filing cabinet", whiteboard: "the whiteboard", server_rack: "the server rack", conference_table: "the conference table", printer: "the printer", bookshelf: "the bookshelf" };

export function EvidenceViewer({ file, open, onOpen, onShow, witnessName }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const items = file.evidence ?? [];
  const current = items.find((e) => e.id === open) ?? null;
  const visual = current && (current.kind === "photo" || current.kind === "object");
  const foundBy = current?.foundation ? file.witnesses?.find((w) => w.id === current.foundation)?.name : "";

  // The folder plays once each time the pop-up is opened on an exhibit.
  const [was, setWas] = useState<string | null>(null);
  const [tied, setTied] = useState(false);
  if (open !== was) {
    setWas(open);
    if (!open) setTied(false);
    else if (!was && open !== "scene" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) setTied(true);
  }

  // fetched ahead of time, so the cover is there the moment the folder appears
  useEffect(() => { new window.Image().src = FOLDER_COVER; }, []);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog ref={ref} className={`ev-dialog${tied ? " tied" : ""}`} aria-label="Evidence" onClose={() => onOpen(null)}
      onClick={(e) => { if (e.target === ref.current || (e.target as HTMLElement).classList.contains("ef")) { if (tied) setTied(false); else onOpen(null); } }}>
      <style>{CSS}</style>
      {open && tied && <EvidenceFolder title={file.title} count={items.length} onDone={() => setTied(false)} />}
      {open && !tied && (
        <div className="ev-shell">
          <nav className="ev-list" aria-label="Exhibits">
            <button type="button" className={open === "scene" ? "on" : ""} aria-current={open === "scene"} onClick={() => onOpen("scene")}>
              <i aria-hidden>3D</i><b>The office</b><span>Walk the scene</span>
            </button>
            {items.map((e, i) => (
              <button key={e.id} type="button" style={{ "--i": i + 1 } as CSSProperties} className={open === e.id ? "on" : ""} aria-current={open === e.id} onClick={() => onOpen(e.id)}>
                <i>{e.id}</i><b>{e.title}</b><span>{KIND[e.kind]}{e.spot ? ` · ${SPOT[e.spot] ?? e.spot}` : ""}</span>
              </button>
            ))}
          </nav>
          <div className="ev-main">
            <header className="ev-head">
              <div>
                <h2>{current ? `${current.id} · ${current.title}` : "The office"}</h2>
                <p>{current ? current.summary : "Where the dispute happened. Each marker is an exhibit found there."}</p>
              </div>
              <button type="button" className="ev-close" onClick={() => onOpen(null)} aria-label="Close evidence">×</button>
            </header>
            {(!current || visual) && (
              <div className="ev-scene">
                <OfficeScene evidence={items} focus={current?.id ?? null} onOpen={(id) => onOpen(id)} />
              </div>
            )}
            {current && (
              <article key={current.id} className={`ev-paper ${current.kind}${visual ? " caption" : ""}`}>
                <div className="ev-tag"><b>Exhibit {current.id}</b><span>{KIND[current.kind]}</span></div>
                {visual && <h3>{current.kind === "photo" ? "What the photo shows" : "The object"}</h3>}
                {current.content.split("\n").map((line, i) => (line.trim() ? <p key={i}>{line}</p> : <br key={i} />))}
              </article>
            )}
            {current && (
              <footer className="ev-foot">
                <span>{foundBy ? `Authenticated through ${foundBy} (Fed. R. Evid. 901).` : "No witness has been named to authenticate this exhibit."}</span>
                {onShow && witnessName && (
                  <button type="button" className="cr-pill cr-glass" onClick={() => { onShow(current); onOpen(null); }}>Show {current.id} to {witnessName}</button>
                )}
              </footer>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}

const CSS = `
  .ev-dialog{ width:min(1120px, calc(100vw - 48px)); height:min(720px, calc(100vh - 48px)); max-width:none; max-height:none; padding:0; border:1px solid rgba(255,255,255,0.95); border-radius:16px;
    background:linear-gradient(175deg, rgba(246,237,221,0.96), rgba(233,212,178,0.96)); -webkit-backdrop-filter:blur(24px); backdrop-filter:blur(24px); box-shadow:0 24px 60px rgba(0,0,0,0.22); color:#000; font-family:inherit; overflow:hidden; }
  .ev-dialog[open]{ transform-origin:50% 0; animation:ev-in 460ms cubic-bezier(.22,1,.36,1) both; }
  /* while the folder is on show there is no panel around it */
  .ev-dialog.tied{ background:transparent; border-color:transparent; box-shadow:none; -webkit-backdrop-filter:none; backdrop-filter:none; }
  .ev-dialog.tied[open]{ animation:none; }
  .ev-dialog::backdrop{ background:rgba(30,30,30,0.28); animation:ev-fade 300ms ease both; }
  @keyframes ev-in{ 0%{ opacity:0; transform:translateY(-10px) scale(0.98, 0.9); filter:blur(6px); } 55%{ opacity:1; filter:blur(0); } 100%{ opacity:1; transform:none; filter:none; } }
  @keyframes ev-fade{ from{ opacity:0 } to{ opacity:1 } }
  .ev-shell{ display:grid; grid-template-columns:250px minmax(0,1fr); height:100%; }
  .ev-list{ display:flex; flex-direction:column; gap:4px; padding:14px 10px; border-right:1px solid rgba(90,44,23,0.16); overflow:auto; }
  /* the exhibit tabs slide out from the side, one after another */
  .ev-list button{ flex:none; display:grid; grid-template-columns:34px minmax(0,1fr); column-gap:9px; row-gap:2px; align-content:center; text-align:left; border:none; border-radius:10px; padding:9px 10px; background:rgba(255,255,255,0.55); cursor:pointer; font:inherit; color:#1b1b1b;
    transition:transform 260ms cubic-bezier(.22,1,.36,1), background 160ms ease; animation:ev-tab 620ms cubic-bezier(.2,1.25,.35,1) backwards; animation-delay:calc(var(--i, 0) * 90ms); }
  .ev-list button i{ grid-row:span 2; align-self:center; display:grid; place-items:center; height:34px; border-radius:7px; background:linear-gradient(180deg, #8a4620 0%, #b8672f 55%, #d9995a 100%); font-style:normal; font-size:11px; font-weight:700; color:#fff3dc; }
  .ev-list button b{ font-size:12px; font-weight:700; }
  .ev-list button span{ font-size:11px; color:#625e5b; }
  .ev-list button:hover{ background:#fff; transform:translateX(4px); }
  .ev-list button.on{ background:#fff; box-shadow:0 3px 10px rgba(0,0,0,0.12); transform:translateX(7px); }
  @keyframes ev-tab{ from{ opacity:0; transform:translateX(-110%); } }
  .ev-main{ display:flex; flex-direction:column; min-width:0; padding:16px 18px; gap:12px; overflow:auto; }
  .ev-head{ display:flex; justify-content:space-between; gap:16px; align-items:flex-start; }
  .ev-head h2{ margin:0; font-size:18px; font-weight:700; }
  .ev-head p{ margin:2px 0 0; font-size:12px; color:#4c4c4c; }
  .ev-close{ flex:none; width:32px; height:32px; border-radius:16px; border:1px solid rgba(255,255,255,0.95); background:rgba(255,255,255,0.6); font-size:18px; line-height:1; cursor:pointer; color:#4c4c4c; }
  .ev-scene{ flex:1; min-height:340px; }
  /* each exhibit comes up as its own page, marked with its number */
  .ev-paper{ position:relative; flex:none; animation:ev-page 640ms cubic-bezier(.2,1.15,.35,1) 140ms backwards; transform-origin:50% 100%; background:#fbf4e4; border-radius:6px; box-shadow:0 2px 10px rgba(0,0,0,0.08); padding:28px 34px; font-family:Georgia, 'Times New Roman', serif; font-size:13px; line-height:1.55; color:#1b1b1b; }
  .ev-paper:not(.caption){ margin:4px 8px 8px 0; min-height:300px; box-shadow:0 3px 14px rgba(0,0,0,0.14), 5px 5px 0 -1px #f1e3c4, 5px 5px 8px rgba(58,28,12,0.16), 0 0 0 1px rgba(0,0,0,0.03); }
  .ev-tag{ display:flex; align-items:center; gap:10px; margin-bottom:16px; padding-bottom:12px; border-bottom:1px solid rgba(90,44,23,0.2); font-family:inherit; font-size:11px; color:#625e5b; }
  .ev-tag b{ padding:5px 11px; border-radius:6px; background:#8a4620; color:#fff3dc; font-size:12px; letter-spacing:.02em; }
  .ev-paper.caption .ev-tag{ margin-bottom:8px; padding-bottom:8px; }
  @keyframes ev-page{ from{ opacity:0; transform:translateY(70px) rotate(-3.5deg) scale(.93); } }
  .ev-paper p{ margin:0 0 6px; white-space:pre-wrap; }
  .ev-paper.email{ font-family:inherit; }
  .ev-paper.record{ font-family:ui-monospace, 'Cascadia Mono', Consolas, monospace; font-size:12px; }
  .ev-paper.caption{ padding:14px 18px; font-family:inherit; font-size:12px; box-shadow:none; background:rgba(251,244,228,0.8); }
  .ev-paper.caption h3{ margin:0 0 4px; font-size:12px; }
  .ev-foot{ display:flex; justify-content:space-between; align-items:center; gap:12px; font-size:11px; color:#625e5b; flex-wrap:wrap; }
  .ev-dialog:focus, .ev-dialog:focus-visible{ outline:none; }
  .ev-dialog button:focus-visible{ outline:2px solid #4c4c4c; outline-offset:2px; }
  @media (max-width: 760px){ .ev-shell{ grid-template-columns:1fr; grid-template-rows:auto 1fr; } .ev-list{ flex-direction:row; overflow-x:auto; border-right:none; border-bottom:1px solid rgba(0,0,0,0.06); } .ev-list button{ min-width:170px; animation-name:ev-tab-up; } .ev-list button:hover, .ev-list button.on{ transform:none; } }
  @keyframes ev-tab-up{ from{ opacity:0; transform:translateY(-110%); } }
  @media (prefers-reduced-motion: reduce){ .ev-dialog[open], .ev-dialog::backdrop, .ev-list button, .ev-paper{ animation-duration:1ms; animation-delay:0ms; } }
`;
