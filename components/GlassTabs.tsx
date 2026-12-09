"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

// A "liquid glass" selector. The frosted pill marks the chosen option. Pick another (click, keys or
// drag) and the pill lifts into a clear lens: it swells, bends whatever it passes over (a refraction
// filter), shows a rainbow rim, springs past its target and settles, then turns back to frosted glass.

type Option = { id: string; label: string };
type Box = { x: number; w: number };
type Phase = "rest" | "moving" | "drag";

// Displacement map for the lens: flat in the middle, bending harder toward the rim, like thick glass.
const LENS_MAP = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAIAAABt+uBvAAABDUlEQVR42u3dywrDIBAF0NGYx2f307sISkqb0C4kFs4wSEs2eriCm5hUymOLWGsvtec6ljruPdVx7xyR649U/6ZPHa/jWX3ztI3vnQ8zOU5vOsy8raWtrq1376axRZTYQl1UiRUCIEA9gRYIgAD1BJohSJAE9QQqECRIggABGhdogiBBEgQI0LhAGQIgW0yCbgRKECQIkC0GCBAgQIAUoJ/LKUiCJEiCJAgQIECAFCBAgAA5SUsQIEAKECBAgAABcpKWICVBEiRBgAABAgQIkDoDchICZItJ0J1A3jiUIEC2GCBA/wvk9hcJkiBAgAYGco+iBElQVyC3AUuQBAECNDCQ72oAAtQVyNehLusJ5QIDyAojh4gAAAAASUVORK5CYII=";

export function GlassTabs({ options, value, onChange, label, className = "", role = "tablist" }: {
  options: Option[]; value: string; onChange: (id: string) => void; label: string; className?: string; role?: "tablist" | "radiogroup";
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [box, setBox] = useState<Box | null>(null);
  const [h, setH] = useState(48);
  const [phase, setPhase] = useState<Phase>("rest");
  const settle = useRef<number | undefined>(undefined);
  const drag = useRef<{ startX: number; offset: number; moved: boolean } | null>(null);
  const filterId = `lg${useId().replace(/[^a-zA-Z0-9]/g, "")}`;

  const measure = useCallback((id: string): Box | null => {
    const b = btnRefs.current[id];
    return b ? { x: b.offsetLeft, w: b.offsetWidth } : null;
  }, []);

  // Place the pill on the chosen option; when it changes, play the lens move.
  const first = useRef(true);
  useLayoutEffect(() => {
    const target = measure(value);
    if (!target) return;
    if (trackRef.current) setH(trackRef.current.offsetHeight);
    if (first.current) { first.current = false; setBox(target); return; }
    if (drag.current) return;
    setPhase("moving");
    setBox(target);
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => setPhase("rest"), 360);
  }, [value, measure]);

  // Keep it in place when the layout or the font changes.
  useEffect(() => {
    const t = trackRef.current;
    if (!t) return;
    const ro = new ResizeObserver(() => { const b = measure(value); if (b) setBox(b); setH(t.offsetHeight); });
    ro.observe(t);
    void document.fonts?.ready.then(() => { const b = measure(value); if (b) setBox(b); });
    return () => ro.disconnect();
  }, [value, measure]);

  useEffect(() => () => window.clearTimeout(settle.current), []);

  function nearest(center: number) {
    let best = options[0]?.id ?? value, d = Infinity;
    for (const o of options) {
      const b = measure(o.id);
      if (b && Math.abs(b.x + b.w / 2 - center) < d) { d = Math.abs(b.x + b.w / 2 - center); best = o.id; }
    }
    return best;
  }

  function onPointerDown(e: React.PointerEvent) {
    if (e.button !== 0 || !box || !trackRef.current) return;
    const local = e.clientX - trackRef.current.getBoundingClientRect().left;
    // Only a press on the pill itself picks it up; a press elsewhere is a plain click.
    if (local < box.x || local > box.x + box.w) return;
    drag.current = { startX: e.clientX, offset: local - box.x, moved: false };
    trackRef.current.setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current, t = trackRef.current;
    if (!d || !t || !box) return;
    if (!d.moved && Math.abs(e.clientX - d.startX) < 4) return;
    d.moved = true;
    window.clearTimeout(settle.current);
    setPhase("drag");
    const local = e.clientX - t.getBoundingClientRect().left;
    const x = Math.max(-8, Math.min(t.offsetWidth - box.w + 8, local - d.offset));
    const near = measure(nearest(x + box.w / 2));
    // While dragging the lens keeps its size but eases toward the width of what it is over.
    setBox({ x, w: near ? box.w + (near.w - box.w) * 0.25 : box.w });
  }
  function onPointerUp() {
    const d = drag.current;
    drag.current = null;
    if (!d || !d.moved || !box) return;
    const id = nearest(box.x + box.w / 2);
    setPhase("moving");
    setBox(measure(id));
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => setPhase("rest"), 360);
    if (id !== value) onChange(id);
    suppressClick.current = true;
  }
  const suppressClick = useRef(false);

  function onKeyDown(e: React.KeyboardEvent) {
    const i = options.findIndex((o) => o.id === value);
    const next = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? options.length - 1 : -1;
    if (next < 0 || next >= options.length || next === i && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    onChange(options[next].id);
    btnRefs.current[options[next].id]?.focus();
  }

  const lifted = phase !== "rest";
  return (
    <div ref={trackRef} role={role} aria-label={label} className={`lg-track ${className}`}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onKeyDown={onKeyDown}>
      <svg width="0" height="0" aria-hidden style={{ position: "absolute" }}>
        <filter id={filterId} x="0" y="0" width={box?.w ?? 100} height={h} filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feImage href={LENS_MAP} x="0" y="0" width={box?.w ?? 100} height={h} preserveAspectRatio="none" result="map" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale={-34} xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      {box && (
        <span className={`lg-pill${lifted ? " lifted" : ""}${phase === "drag" ? " dragging" : ""}`} aria-hidden
          style={{ transform: `translateX(${box.x}px)`, width: box.w, ["--lg-filter" as string]: `url(#${filterId})` }}>
          <span className="lg-glass" />
        </span>
      )}
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button key={o.id} ref={(el) => { btnRefs.current[o.id] = el; }} type="button"
            role={role === "tablist" ? "tab" : "radio"} {...(role === "tablist" ? { "aria-selected": on } : { "aria-checked": on })}
            tabIndex={on ? 0 : -1} className={`lg-opt${on ? " on" : ""}`}
            onClick={() => { if (suppressClick.current) { suppressClick.current = false; return; } onChange(o.id); }}>
            {o.label}
          </button>
        );
      })}
      <style>{LG_CSS}</style>
    </div>
  );
}

const LG_CSS = `
  .lg-track{ position:relative; display:flex; align-items:center; gap:20px; touch-action:pan-y; user-select:none; -webkit-user-select:none; }
  .lg-opt{ position:relative; z-index:2; height:44px; padding:0 12px; margin:0 -12px; border:none; background:none; font:inherit; font-size:14px; font-weight:500; line-height:20px; color:#4c4c4c; cursor:pointer; white-space:nowrap; border-radius:24px; transition:color 200ms ease; }
  .lg-opt.on{ color:#1b1b1b; }
  .lg-opt:focus-visible{ outline:2px solid #4c4c4c; outline-offset:2px; }

  /* The pill moves with a spring that overshoots, and scales up while it is a lens. */
  .lg-pill{ position:absolute; left:0; top:0; bottom:0; z-index:1; pointer-events:none;
    transition:transform 440ms cubic-bezier(.3,1.12,.5,1), width 440ms cubic-bezier(.3,1.12,.5,1); will-change:transform; }
  .lg-pill.dragging{ transition:none; }
  .lg-glass{ position:absolute; inset:0; border-radius:24px;
    background:linear-gradient(180deg, rgba(217,217,217,0.23) 0%, rgba(236,236,236,0.38) 34%, rgba(236,236,236,0.3) 85%, rgba(255,255,255,0.75) 100%), rgba(255,255,255,0.16);
    border:1px solid rgba(255,255,255,0.95);
    box-shadow:0 5px 13px rgba(106,106,106,0.1), inset 0 -3px 7px rgba(255,255,255,0.92), inset 0 2px 7px rgba(71,71,71,0.05);
    transition:transform 200ms cubic-bezier(.3,1.08,.5,1), background 180ms ease, box-shadow 220ms ease; }

  /* Lifted: a clear lens above the labels that magnifies and bends them. No tint, just a thin bright rim. */
  .lg-pill.lifted{ z-index:3; }
  .lg-pill.lifted .lg-glass{ transform:scale(1.07, 1.1); background:transparent;
    -webkit-backdrop-filter:none; backdrop-filter:var(--lg-filter);
    box-shadow:0 8px 22px rgba(0,0,0,0.10), inset 0 0 0 1px rgba(255,255,255,0.95), inset 0 1px 2px rgba(255,255,255,0.9), inset 0 -1px 3px rgba(0,0,0,0.06); }
  .lg-pill.dragging .lg-glass{ transform:scale(1.09, 1.13); }

  /* Phones: shorter, tighter tabs. */
  @media (max-width: 760px){
    .lg-track{ gap:12px; }
    .lg-opt{ height:32px; padding:0 8px; margin:0 -8px; font-size:12px; line-height:16px; border-radius:17px; }
  }

  @media (prefers-reduced-motion: reduce){
    .lg-pill{ transition:transform 160ms ease, width 160ms ease; }
    .lg-pill.lifted .lg-glass, .lg-pill.dragging .lg-glass{ transform:none; }
  }
`;

// The same lens for single buttons: press one and it lifts into a clear lens that swells and bends
// what is behind it, then springs back (with a small bounce) when released. One shared filter is
// resized to whichever button is pressed. Mount once inside the area whose buttons should do this.
export function LensPress({ selector }: { selector: string }) {
  const [size, setSize] = useState({ w: 100, h: 40 });
  const id = "lg-press";

  useEffect(() => {
    let current: HTMLElement | null = null;
    let since = 0;
    let timer: number | undefined;

    function lift(el: HTMLElement) {
      window.clearTimeout(timer);
      if (current && current !== el) current.classList.remove("lg-pressed");
      const r = el.getBoundingClientRect();
      // Big targets swell less than small ones, so a large card never balloons.
      el.style.setProperty("--lg-sx", String(1 + Math.min(0.06, 5 / Math.max(r.width, 1))));
      el.style.setProperty("--lg-sy", String(1 + Math.min(0.08, 3 / Math.max(r.height, 1))));
      setSize({ w: Math.max(1, Math.round(r.width)), h: Math.max(1, Math.round(r.height)) });
      el.classList.add("lg-pressed");
      current = el;
      since = performance.now();
    }
    function drop() {
      const el = current;
      if (!el) return;
      // Hold the lens long enough to be seen, even for a quick tap.
      const wait = Math.max(0, 70 - (performance.now() - since));
      timer = window.setTimeout(() => { el.classList.remove("lg-pressed"); if (current === el) current = null; }, wait);
    }
    const target = (e: Event) => {
      const el = (e.target as Element | null)?.closest?.(selector) as HTMLElement | null;
      return el && !(el as HTMLButtonElement).disabled ? el : null;
    };
    const down = (e: PointerEvent) => { if (e.button === 0) { const el = target(e); if (el) lift(el); } };
    const key = (e: KeyboardEvent) => {
      if ((e.key === "Enter" || e.key === " ") && !e.repeat) { const el = target(e); if (el) { lift(el); drop(); } }
    };
    document.addEventListener("pointerdown", down);
    document.addEventListener("pointerup", drop);
    document.addEventListener("pointercancel", drop);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointerup", drop);
      document.removeEventListener("pointercancel", drop);
      document.removeEventListener("keydown", key);
      window.clearTimeout(timer);
    };
  }, [selector]);

  return (
    <>
      <svg width="0" height="0" aria-hidden style={{ position: "absolute" }}>
        <filter id={id} x="0" y="0" width={size.w} height={size.h} filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feImage href={LENS_MAP} x="0" y="0" width={size.w} height={size.h} preserveAspectRatio="none" result="map" />
          <feDisplacementMap in="SourceGraphic" in2="map" scale={-Math.min(34, Math.max(14, size.h * 0.7))} xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      <style>{`
        ${selector}{ transition:transform 260ms cubic-bezier(.3,1.12,.5,1), background 200ms ease, box-shadow 200ms ease, backdrop-filter 200ms ease; }
        ${selector.split(",").map((s) => `${s.trim()}.lg-pressed`).join(", ")}{
          transform:scale(var(--lg-sx, 1.05), var(--lg-sy, 1.07)) !important; transition-duration:180ms;
          background:transparent !important; -webkit-backdrop-filter:none; backdrop-filter:url(#${id});
          box-shadow:0 8px 22px rgba(0,0,0,0.10), inset 0 0 0 1px rgba(255,255,255,0.95), inset 0 1px 2px rgba(255,255,255,0.9), inset 0 -1px 3px rgba(0,0,0,0.06) !important;
          border-color:rgba(255,255,255,0.95) !important; position:relative; z-index:4; }
        @media (prefers-reduced-motion: reduce){ ${selector}{ transition:background 150ms ease; } ${selector.split(",").map((s) => `${s.trim()}.lg-pressed`).join(", ")}{ transform:none !important; } }
      `}</style>
    </>
  );
}
