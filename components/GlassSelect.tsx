"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";

// A dropdown in the same glass style. Opening it, the frosted panel glides out of the field: it
// grows down from the top edge, its corners and blur settle, and the options fade in just after.
// A soft glass highlight glides between options as you hover or use the arrow keys.

type Option = { value: string; label: string };
type State = "closed" | "open" | "closing";

export function GlassSelect({ value, options, onChange, label }: { value: string; options: Option[]; onChange: (v: string) => void; label: string }) {
  const [state, setState] = useState<State>("closed");
  const [active, setActive] = useState(0);
  const [hi, setHi] = useState<{ y: number; h: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const typed = useRef({ text: "", at: 0 });
  const id = useId();
  const selected = Math.max(0, options.findIndex((o) => o.value === value));
  const open = state === "open";

  function show() {
    window.clearTimeout(closeTimer.current);
    setActive(selected);
    setState("open");
  }
  function hide(focusButton = false) {
    if (state === "closed") return;
    setState("closing");
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setState("closed"), 260);
    if (focusButton) btnRef.current?.focus();
  }
  function pick(i: number) {
    const o = options[i];
    if (o) onChange(o.value);
    hide(true);
  }

  // Close on a press outside.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!rootRef.current?.contains(e.target as Node)) hide(); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  });
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  // Move the highlight to the active option and keep it in view.
  useLayoutEffect(() => {
    if (state === "closed") return;
    const li = listRef.current?.children[active] as HTMLElement | undefined;
    if (!li) return;
    const list = listRef.current!;
    if (li.offsetTop < list.scrollTop) list.scrollTop = li.offsetTop - 6;
    else if (li.offsetTop + li.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = li.offsetTop + li.offsetHeight - list.clientHeight + 6;
    place();
  }, [active, state]);

  // The highlight sits outside the scrolling list, so follow the list's scroll.
  function place() {
    const list = listRef.current;
    const li = list?.children[active] as HTMLElement | undefined;
    if (list && li) setHi({ y: li.offsetTop - list.scrollTop, h: li.offsetHeight });
  }

  function onKey(e: React.KeyboardEvent) {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); show(); }
      return;
    }
    const last = options.length - 1;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(last, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "Home") { e.preventDefault(); setActive(0); }
    else if (e.key === "End") { e.preventDefault(); setActive(last); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(active); }
    else if (e.key === "Escape") { e.preventDefault(); hide(true); }
    else if (e.key === "Tab") hide();
    else if (e.key.length === 1) {
      // Type the first letters of an option to jump to it.
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : "") + e.key.toLowerCase(), at: now };
      const i = options.findIndex((o) => o.label.toLowerCase().startsWith(typed.current.text));
      if (i >= 0) setActive(i);
    }
  }

  return (
    <div ref={rootRef} className={`gs-root gs-${state}`}>
      <button ref={btnRef} type="button" className="gs-button" aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${options[selected]?.label ?? ""}`}
        aria-controls={`${id}-list`} onClick={() => (open ? hide() : show())} onKeyDown={onKey}>
        <span className="gs-value">{options[selected]?.label}</span>
        <svg className="gs-chev" width="12" height="12" viewBox="0 0 12 12" aria-hidden><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {state !== "closed" && (
        <div className="gs-pop" onKeyDown={onKey}>
          {hi && <span className="gs-hi" aria-hidden style={{ transform: `translateY(${hi.y}px)`, height: hi.h }} />}
          <ul ref={listRef} id={`${id}-list`} role="listbox" aria-label={label} className="gs-list" onScroll={place} aria-activedescendant={`${id}-o${active}`} tabIndex={-1}>
            {options.map((o, i) => (
              <li key={o.value} id={`${id}-o${i}`} role="option" aria-selected={i === selected} className={`gs-opt${i === selected ? " sel" : ""}${i === active ? " act" : ""}`}
                onPointerEnter={() => setActive(i)} onPointerDown={(e) => e.preventDefault()} onClick={() => pick(i)}>
                <span className="gs-label">{o.label}</span>
                {i === selected && <svg className="gs-tick" width="14" height="14" viewBox="0 0 14 14" aria-hidden><path d="M3 7.4 5.8 10 11 4.2" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <style>{GS_CSS}</style>
    </div>
  );
}

const GLIDE = "cubic-bezier(.22,1,.36,1)"; // ease-out-quint: fast start, long soft landing, no bounce

const GS_CSS = `
  .gs-root{ position:relative; }
  .gs-button{ width:100%; display:flex; align-items:center; gap:10px; text-align:left; font:inherit; font-size:14px; font-weight:400; color:#1b1b1b; border:1px solid rgba(255,255,255,0.95); border-radius:10px; background:rgba(255,255,255,0.45); padding:9px 12px; cursor:pointer; box-sizing:border-box;
    transition:background 220ms ease, box-shadow 320ms ${GLIDE}, border-radius 320ms ${GLIDE}; }
  .gs-button:hover{ background:rgba(255,255,255,0.6); }
  .gs-open .gs-button{ background:rgba(255,255,255,0.7); box-shadow:0 6px 18px rgba(0,0,0,0.08); }
  .gs-value{ flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .gs-chev{ flex:none; color:#4c4c4c; transition:transform 360ms ${GLIDE}; }
  .gs-open .gs-chev{ transform:rotate(180deg); }

  /* The panel: frosted enough to read over the page, gliding out of the field's top edge. */
  .gs-pop{ position:absolute; z-index:30; left:0; right:0; top:calc(100% + 6px); border-radius:14px; overflow:hidden;
    background:rgba(248,248,247,0.94); -webkit-backdrop-filter:blur(24px) saturate(1.4); backdrop-filter:blur(24px) saturate(1.4);
    border:1px solid rgba(255,255,255,0.95);
    box-shadow:0 18px 40px rgba(0,0,0,0.14), 0 2px 6px rgba(0,0,0,0.06), inset 0 1px 2px rgba(255,255,255,0.9);
    transform-origin:50% 0; animation:gs-in 420ms ${GLIDE} both; }
  .gs-closing .gs-pop{ animation:gs-out 240ms cubic-bezier(.5,0,.75,0) both; }
  @keyframes gs-in{
    0%{ opacity:0; transform:translateY(-8px) scale(0.97, 0.55); border-radius:24px; filter:blur(6px); }
    55%{ opacity:1; filter:blur(0); }
    100%{ opacity:1; transform:none; border-radius:14px; filter:none; }
  }
  @keyframes gs-out{
    from{ opacity:1; transform:none; }
    to{ opacity:0; transform:translateY(-6px) scale(0.98, 0.7); filter:blur(3px); }
  }
  .gs-root .gs-list{ position:relative; list-style:none; margin:0; padding:6px; max-height:300px; overflow:auto; outline:none; scrollbar-width:none; }
  .gs-list::-webkit-scrollbar{ display:none; }
  .gs-root .gs-opt{ position:relative; z-index:1; display:flex; align-items:center; gap:10px; list-style:none; margin:0; min-height:36px; padding:0 12px; border-radius:10px; font-size:13.5px; line-height:1.3; color:#4c4c4c; cursor:pointer; transition:color 160ms ease; opacity:0; animation:gs-fade 360ms ${GLIDE} 90ms both; }
  .gs-root .gs-opt::marker{ content:none; }
  .gs-label{ flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .gs-opt.act{ color:#1b1b1b; }
  .gs-tick{ flex:none; color:#1b1b1b; }
  .gs-opt.sel{ color:#1b1b1b; font-weight:500; }
  @keyframes gs-fade{ from{ opacity:0; transform:translateY(-4px); } to{ opacity:1; transform:none; } }

  /* The highlight glides between options rather than jumping. */
  .gs-hi{ position:absolute; z-index:0; left:6px; right:6px; top:0; border-radius:10px; pointer-events:none;
    background:linear-gradient(180deg, rgba(255,255,255,0.55), rgba(255,255,255,0.85)); border:1px solid rgba(255,255,255,0.95);
    box-shadow:0 3px 10px rgba(106,106,106,0.12), inset 0 -2px 5px rgba(255,255,255,0.9);
    transition:transform 300ms ${GLIDE}, height 300ms ${GLIDE}; }
  .gs-button:focus-visible{ outline:2px solid #4c4c4c; outline-offset:2px; }

  @media (prefers-reduced-motion: reduce){
    .gs-pop, .gs-closing .gs-pop, .gs-opt{ animation-duration:1ms; animation-delay:0ms; }
    .gs-hi, .gs-chev{ transition:none; }
  }
`;
