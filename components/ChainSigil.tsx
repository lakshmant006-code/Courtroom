"use client";

import { useEffect, useRef } from "react";
import { SHAPES } from "@/lib/sigil";
import { sigilAnchor } from "@/components/CourtroomScene";

// When an action is ticked off, its own letters come loose from the list and travel to the top, where
// they settle into that action's symbol behind the judge. Each action moves in its own way:
// drifting up, parting into two streams, corkscrewing, bursting apart, or rippling like a ribbon.
export type Flight = {
  id: string;
  /** Which symbol, and which way of travelling. */
  kind: number;
  /** Each letter where it sits on the page (document coordinates). */
  letters: { ch: string; x: number; y: number }[];
  size: number;
  family: string;
  color: string;
};

/** Reads the position of every visible letter inside an element. */
export function readLetters(el: HTMLElement, id: string, kind: number): Flight | null {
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
  return { id, kind, letters, size: parseFloat(style.fontSize) || 12, family: style.fontFamily, color: style.color };
}

const TRAVEL = 2600, STAGGER = 1300, SETTLE = 700; // milliseconds

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const ease = (v: number) => (v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2);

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
    const style = flight.kind % SHAPES.length;
    const slots = SHAPES[style];
    const bits = flight.letters.map((l, i) => {
      // where it drifts to as it comes loose, and how it approaches from below
      let loose = { x: rand(70), y: -50 - Math.random() * 90 };
      let near = { x: rand(130), y: 90 + Math.random() * 120 };
      let delay = (i / n) * STAGGER + Math.random() * 180;
      if (style === 1) { // two streams that part and meet again
        const side = i % 2 ? 1 : -1;
        loose = { x: side * 260, y: -60 };
        near = { x: side * 280, y: 40 };
      } else if (style === 2) { // one orderly line, which the loop below twists into a corkscrew
        loose = { x: 0, y: -120 };
        near = { x: 0, y: 160 };
        delay = (i / n) * STAGGER;
      } else if (style === 3) { // burst apart in every direction, then gather
        const a = Math.random() * Math.PI * 2;
        loose = { x: Math.cos(a) * 330, y: Math.sin(a) * 240 - 60 };
        near = { x: Math.cos(a) * 150, y: Math.sin(a) * 150 };
        delay = Math.random() * 250;
      } else if (style === 4) { // a rippling ribbon
        loose = { x: -40, y: -100 };
        near = { x: 40, y: 150 };
        delay = (i / n) * STAGGER;
      }
      return { ...l, i, delay, slot: slots[Math.floor((i / n) * slots.length)], loose, near };
    });

    let raf = 0;
    const start = performance.now();
    const end = STAGGER + 180 + TRAVEL + SETTLE;
    const frame = (now: number) => {
      const t = now - start;
      ctx.clearRect(0, 0, W, H);
      const seat = sigilAnchor.get?.(style) ?? { x: W / 2, y: H * 0.3, r: 60, spin: 0 };
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = flight.color;
      ctx.shadowColor = night ? "rgba(0,0,0,0.9)" : "rgba(255,255,255,0.95)";
      const cos = Math.cos(seat.spin), sin = Math.sin(seat.spin); // land on the turning symbol

      for (const b of bits) {
        const u = clamp((t - b.delay) / TRAVEL);
        const k = ease(u);
        const x0 = b.x - window.scrollX, y0 = b.y - window.scrollY; // stays with the list while the page scrolls
        const x3 = seat.x + (b.slot.x * cos - b.slot.y * sin) * seat.r;
        const y3 = seat.y + (b.slot.x * sin + b.slot.y * cos) * seat.r;
        const x1 = x0 + b.loose.x, y1 = y0 + b.loose.y;
        const x2 = x3 + b.near.x, y2 = y3 + b.near.y;
        const m = 1 - k;
        let x = m * m * m * x0 + 3 * m * m * k * x1 + 3 * m * k * k * x2 + k * k * k * x3;
        let y = m * m * m * y0 + 3 * m * m * k * y1 + 3 * m * k * k * y2 + k * k * k * y3;
        const swell = Math.sin(u * Math.PI);
        if (style === 2) {
          const a = u * Math.PI * 7 + b.i * 0.3;
          x += Math.cos(a) * 90 * swell;
          y += Math.sin(a) * 45 * swell;
        } else if (style === 4) {
          x += Math.sin(u * Math.PI * 5 + b.i * 0.35) * 95 * swell;
        }
        // grows while in the air, then shrinks to its place in the symbol
        const landed = Math.max(6, seat.r * 0.12);
        const size = flight.size + (landed - flight.size) * k + Math.sin(u * Math.PI) * 12;
        const air = Math.sin(u * Math.PI);

        ctx.save();
        ctx.globalAlpha = 1 - air * 0.25;
        ctx.shadowBlur = 3 + air * 9; // soft, diffused edges mid-flight
        ctx.translate(x, y);
        const turn = Math.atan2(Math.sin(b.slot.angle + seat.spin), Math.cos(b.slot.angle + seat.spin));
        ctx.rotate(turn * ease(clamp((u - 0.7) / 0.3)));
        ctx.font = `400 ${size}px ${flight.family}`;
        ctx.fillText(b.ch, 0, 0);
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
