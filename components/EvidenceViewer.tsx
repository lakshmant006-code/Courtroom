"use client";

import { useEffect, useRef } from "react";
import type { CaseFile, Evidence } from "@/lib/caseFile";
import { OfficeScene } from "@/components/OfficeScene";

// The exhibits of a case. Papers (documents, contracts, emails, records) read as pages;
// photos and objects open the 3D office framed on where they were found. "The office"
// lets the student walk the whole scene and find each exhibit's marker.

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

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog ref={ref} className="ev-dialog" aria-label="Evidence" onClose={() => onOpen(null)}
      onClick={(e) => { if (e.target === ref.current) onOpen(null); }}>
      <style>{CSS}</style>
      {open && (
        <div className="ev-shell">
          <nav className="ev-list" aria-label="Exhibits">
            <button type="button" className={open === "scene" ? "on" : ""} aria-current={open === "scene"} onClick={() => onOpen("scene")}>
              <b>The office</b><span>Walk the scene</span>
            </button>
            {items.map((e) => (
              <button key={e.id} type="button" className={open === e.id ? "on" : ""} aria-current={open === e.id} onClick={() => onOpen(e.id)}>
                <b>{e.id} · {e.title}</b><span>{KIND[e.kind]}{e.spot ? ` · ${SPOT[e.spot] ?? e.spot}` : ""}</span>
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
              <article className={`ev-paper ${current.kind}${visual ? " caption" : ""}`}>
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
    background:rgba(246,246,245,0.94); -webkit-backdrop-filter:blur(24px); backdrop-filter:blur(24px); box-shadow:0 24px 60px rgba(0,0,0,0.22); color:#000; font-family:inherit; overflow:hidden; }
  .ev-dialog[open]{ transform-origin:50% 0; animation:ev-in 460ms cubic-bezier(.22,1,.36,1) both; }
  .ev-dialog::backdrop{ background:rgba(30,30,30,0.28); animation:ev-fade 300ms ease both; }
  @keyframes ev-in{ 0%{ opacity:0; transform:translateY(-10px) scale(0.98, 0.9); filter:blur(6px); } 55%{ opacity:1; filter:blur(0); } 100%{ opacity:1; transform:none; filter:none; } }
  @keyframes ev-fade{ from{ opacity:0 } to{ opacity:1 } }
  .ev-shell{ display:grid; grid-template-columns:250px minmax(0,1fr); height:100%; }
  .ev-list{ display:flex; flex-direction:column; gap:4px; padding:14px 10px; border-right:1px solid rgba(0,0,0,0.06); overflow:auto; }
  .ev-list button{ display:flex; flex-direction:column; gap:2px; text-align:left; border:none; border-radius:10px; padding:9px 12px; background:none; cursor:pointer; font:inherit; color:#1b1b1b; }
  .ev-list button b{ font-size:12px; font-weight:700; }
  .ev-list button span{ font-size:11px; color:#625e5b; }
  .ev-list button:hover{ background:rgba(0,0,0,0.04); }
  .ev-list button.on{ background:#fff; box-shadow:0 2px 6px rgba(0,0,0,0.08); }
  .ev-main{ display:flex; flex-direction:column; min-width:0; padding:16px 18px; gap:12px; overflow:auto; }
  .ev-head{ display:flex; justify-content:space-between; gap:16px; align-items:flex-start; }
  .ev-head h2{ margin:0; font-size:18px; font-weight:700; }
  .ev-head p{ margin:2px 0 0; font-size:12px; color:#4c4c4c; }
  .ev-close{ flex:none; width:32px; height:32px; border-radius:16px; border:1px solid rgba(255,255,255,0.95); background:rgba(255,255,255,0.6); font-size:18px; line-height:1; cursor:pointer; color:#4c4c4c; }
  .ev-scene{ flex:1; min-height:340px; }
  .ev-paper{ background:#fff; border-radius:6px; box-shadow:0 2px 10px rgba(0,0,0,0.08); padding:28px 34px; font-family:Georgia, 'Times New Roman', serif; font-size:13px; line-height:1.55; color:#1b1b1b; }
  .ev-paper p{ margin:0 0 6px; white-space:pre-wrap; }
  .ev-paper.email{ font-family:inherit; }
  .ev-paper.record{ font-family:ui-monospace, 'Cascadia Mono', Consolas, monospace; font-size:12px; }
  .ev-paper.caption{ padding:14px 18px; font-family:inherit; font-size:12px; box-shadow:none; background:rgba(255,255,255,0.6); }
  .ev-paper.caption h3{ margin:0 0 4px; font-size:12px; }
  .ev-foot{ display:flex; justify-content:space-between; align-items:center; gap:12px; font-size:11px; color:#625e5b; flex-wrap:wrap; }
  .ev-dialog:focus, .ev-dialog:focus-visible{ outline:none; }
  .ev-dialog button:focus-visible{ outline:2px solid #4c4c4c; outline-offset:2px; }
  @media (max-width: 760px){ .ev-shell{ grid-template-columns:1fr; grid-template-rows:auto 1fr; } .ev-list{ flex-direction:row; overflow-x:auto; border-right:none; border-bottom:1px solid rgba(0,0,0,0.06); } .ev-list button{ flex:none; } }
  @media (prefers-reduced-motion: reduce){ .ev-dialog[open], .ev-dialog::backdrop{ animation-duration:1ms; } }
`;
