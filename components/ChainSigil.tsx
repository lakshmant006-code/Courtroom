"use client";

import { useEffect, useRef } from "react";
import { SIGIL } from "@/lib/sigil";
import { sigilAnchor } from "@/components/CourtroomScene";

// When an action is ticked off, its own letters come loose from the list one after another and drift
// up into the symbol behind the judge.
// In the air they are kinetic type: each letter breaks into dithered pixels, swells and stretches the
// way it is moving, leaves fading echoes behind, and turns solid again as it lands.
export type Flight = {
  id: string;
  /** Each letter where it sits on the page (document coordinates). */
  letters: { ch: string; x: number; y: number }[];
  size: number;
  family: string;
  color: string;
};

/** Reads the position of every visible letter inside an element. */
export function readLetters(el: HTMLElement, id: string): Flight | null {
  const node = el.firstChild;
  if (!node || node.nodeType !== Node.TEXT_NODE) return null;
  const text = node.textContent ?? "";
  const range = document.createRange();
  const letters: Flight["letters"] = [];
  for (let i = 0; i < text.length; i++) {
    if (!text[i].trim()) continue;
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    const box = range.getBoundingClientRect();
    letters.push({ ch: text[i], x: box.left + box.width / 2 + window.scrollX, y: box.top + box.height / 2 + window.scrollY });
  }
  const style = getComputedStyle(el);
  return { id, letters, size: parseFloat(style.fontSize) || 12, family: style.fontFamily, color: style.color };
}

const TRAVEL = 3000, STAGGER = 2400, SETTLE = 700; // milliseconds

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const ease = (v: number) => (v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2);

// 4 x 4 ordered dither: a pixel shows when the density is above its threshold.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const GRID = 14; // pixels across one letter's box
type Cell = { x: number; y: number; col: number; row: number }; // x and y in units of the font size

/** A letter as a small bitmap. */
function pixels(ch: string, family: string): Cell[] {
  const side = GRID * 6;
  const c = document.createElement("canvas");
  c.width = c.height = side;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.font = `400 ${side * 0.8}px ${family}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(ch, side / 2, side / 2);
  const data = g.getImageData(0, 0, side, side).data;
  const cells: Cell[] = [];
  for (let row = 0; row < GRID; row++) {
    for (let col = 0; col < GRID; col++) {
      let ink = 0;
      for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) ink += data[((row * 6 + y) * side + col * 6 + x) * 4 + 3];
      if (ink / 36 > 70) cells.push({ x: ((col + 0.5) / GRID - 0.5) / 0.8, y: ((row + 0.5) / GRID - 0.5) / 0.8, col, row });
    }
  }
  return cells;
}

/** Draws a bitmap letter with only `density` of its pixels, `shift` moving the pattern so it shimmers. */
function dither(ctx: CanvasRenderingContext2D, cells: Cell[], size: number, density: number, shift: number, scatter: number) {
  const px = Math.max(1, (size / GRID / 0.8) * 0.92);
  for (const c of cells) {
    const threshold = BAYER[((c.row + shift) % 4) * 4 + ((c.col + shift * 2) % 4)];
    if (threshold > density) continue;
    // the pixels that are about to vanish drift furthest from the letter
    const drift = scatter * threshold * size;
    ctx.fillRect(c.x * size - px / 2 + Math.sin(c.col * 12.9 + c.row * 4.1) * drift, c.y * size - px / 2 + Math.cos(c.row * 7.3 + c.col * 2.7) * drift, px, px);
  }
}

export function ChainSigil({ flight, night, onDone }: { flight: Flight; night: boolean; onDone: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const cv = ref.current!;
    const ctx = cv.getContext("2d")!;
    const dpr = Math.min(window.devicePixelRatio, 2);
    const W = window.innerWidth, H = window.innerHeight;
    cv.width = W * dpr;
    cv.height = H * dpr;
    ctx.scale(dpr, dpr);

    const n = flight.letters.length;
    const rand = (spread: number) => (Math.random() - 0.5) * 2 * spread;
    const bits = flight.letters.map((l, i) => ({
      ...l,
      i,
      // strictly one after another, from the first letter to the last
      delay: (i / Math.max(1, n - 1)) * STAGGER,
      slot: SIGIL[Math.floor((i / n) * SIGIL.length)],
      // where it drifts to as it comes loose, and how it approaches from below
      loose: { x: rand(70), y: -50 - Math.random() * 90 },
      near: { x: rand(130), y: 90 + Math.random() * 120 },
    }));

    const glyphs = new Map<string, Cell[]>();
    for (const b of bits) if (!glyphs.has(b.ch)) glyphs.set(b.ch, pixels(b.ch, flight.family));

    let raf = 0;
    const start = performance.now();
    const end = STAGGER + TRAVEL + SETTLE;
    const frame = (now: number) => {
      const t = now - start;
      ctx.clearRect(0, 0, W, H);
      const seat = sigilAnchor.get?.() ?? { x: W / 2, y: H * 0.3, r: 60, spin: 0 };
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.shadowColor = night ? "rgba(0,0,0,0.9)" : "rgba(255,255,255,0.95)";
      const cos = Math.cos(seat.spin), sin = Math.sin(seat.spin); // land on the turning symbol
      const shimmer = Math.floor(t / 90);

      for (const b of bits) {
        const u = clamp((t - b.delay) / TRAVEL);
        const x0 = b.x - window.scrollX, y0 = b.y - window.scrollY; // stays with the list while the page scrolls
        const x3 = seat.x + (b.slot.x * cos - b.slot.y * sin) * seat.r;
        const y3 = seat.y + (b.slot.x * sin + b.slot.y * cos) * seat.r;
        const x1 = x0 + b.loose.x, y1 = y0 + b.loose.y;
        const x2 = x3 + b.near.x, y2 = y3 + b.near.y;
        const path = (v: number) => {
          const k = ease(v), m = 1 - k;
          const x = m * m * m * x0 + 3 * m * m * k * x1 + 3 * m * k * k * x2 + k * k * k * x3;
          const y = m * m * m * y0 + 3 * m * m * k * y1 + 3 * m * k * k * y2 + k * k * k * y3;
          return { x, y };
        };
        // grows while in the air, then shrinks to its place in the symbol
        const landed = Math.max(6, seat.r * 0.12);
        const sizeAt = (v: number) => flight.size + (landed - flight.size) * ease(v) + Math.sin(v * Math.PI) ** 2 * 30; // big enough to read as type
        const air = Math.sin(u * Math.PI);
        const cells = glyphs.get(b.ch)!;
        const shift = (shimmer + b.i) % 4;
        // how broken up the letter is: whole at both ends, mostly gone to pixels in between
        const broken = clamp(u / 0.1) * clamp((0.92 - u) / 0.18);
        ctx.fillStyle = flight.color;
        ctx.shadowBlur = 0;

        // what it leaves behind on the list, dissolving
        const trace = clamp((t - b.delay) / 700);
        if (trace > 0 && trace < 1) {
          ctx.save();
          ctx.translate(x0, y0);
          dither(ctx, cells, flight.size * (1 + trace * 0.25), (1 - trace) * 0.8, shift, trace * 1.6);
          ctx.restore();
        }

        // echoes trailing along the path, each fainter and more broken
        if (broken > 0.05) {
          for (let e = 3; e >= 1; e--) {
            const v = u - e * 0.035;
            if (v <= 0) continue;
            const at = path(v);
            ctx.save();
            ctx.globalAlpha = 0.5 / e;
            ctx.translate(at.x, at.y);
            dither(ctx, cells, sizeAt(v), 0.55 - e * 0.12, (shift + e) % 4, 0.5 + e * 0.25);
            ctx.restore();
          }
        }

        const here = path(u), ahead = path(Math.min(1, u + 0.015));
        const speed = clamp(Math.hypot(ahead.x - here.x, ahead.y - here.y) / 18);
        const heading = Math.atan2(ahead.y - here.y, ahead.x - here.x);
        const turn = Math.atan2(Math.sin(b.slot.angle + seat.spin), Math.cos(b.slot.angle + seat.spin));
        ctx.save();
        ctx.translate(here.x, here.y);
        // stretched the way it is travelling
        ctx.rotate(heading);
        ctx.scale(1 + speed * 0.45 * broken, 1 - speed * 0.2 * broken);
        ctx.rotate(-heading);
        ctx.rotate(turn * ease(clamp((u - 0.7) / 0.3)) + Math.sin(u * Math.PI * 3 + b.i) * 0.35 * air);
        if (broken < 0.35) {
          ctx.shadowBlur = 3;
          ctx.font = `400 ${sizeAt(u)}px ${flight.family}`;
          ctx.fillText(b.ch, 0, 0);
        } else {
          dither(ctx, cells, sizeAt(u), 1 - broken * 0.34, shift, broken * 0.1);
        }
        ctx.restore();
      }

      if (t < end) raf = requestAnimationFrame(frame);
      else done.current(); // hand over to the symbol in the 3D room
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [flight, night]);

  return <canvas ref={ref} aria-hidden style={{ position: "fixed", inset: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 80 }} />;
}

/** A round button that stays on top of the symbol in the 3D room, so it can be clicked. */
export function SigilButton({ label, onClick }: { label: string; onClick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let raf = 0;
    const follow = () => {
      const el = ref.current, seat = sigilAnchor.get?.(), area = el?.parentElement?.getBoundingClientRect();
      if (el && seat && area) {
        const r = Math.max(22, seat.r);
        el.style.display = "block";
        el.style.width = el.style.height = `${r * 2}px`;
        el.style.transform = `translate(${seat.x - area.left - r}px, ${seat.y - area.top - r}px)`;
      }
      raf = requestAnimationFrame(follow);
    };
    raf = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(raf);
  }, []);
  return <button ref={ref} type="button" className="cr-sigil" aria-label={label} title={label} onClick={onClick} />;
}
