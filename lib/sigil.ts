// The symbol behind the judge, written entirely in the letters of completed actions. The flying overlay
// and the 3D courtroom share these positions.
export type Slot = { x: number; y: number; angle: number }; // x and y are in units of the symbol's radius

function shape(build: (kit: {
  ring: (cx: number, cy: number, r: number, n: number, keep?: (x: number, y: number) => boolean) => void;
  put: (x: number, y: number, angle: number) => void;
}) => void): Slot[] {
  const slots: Slot[] = [];
  const put = (x: number, y: number, angle: number) => { slots.push({ x, y, angle }); };
  const ring = (cx: number, cy: number, r: number, n: number, keep: (x: number, y: number) => boolean = () => true) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (keep(x, y)) put(x, y, a + Math.PI / 2);
    }
  };
  build({ ring, put });
  return slots;
}

// the eclipse: a sun with a crescent moon across it
export const SIGIL: Slot[] = shape(({ ring, put }) => {
  ring(0, 0, 1, 74);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
    for (const d of i % 2 ? [0.7, 0.8] : [0.68, 0.77, 0.86]) put(Math.cos(a) * d, Math.sin(a) * d, a);
  }
  const inMoon = (x: number, y: number) => Math.hypot(x - 0.14, y + 0.1) < 0.43;
  ring(0, 0, 0.54, 42, (x, y) => !inMoon(x, y));
  ring(0.14, -0.1, 0.43, 34, (x, y) => Math.hypot(x, y) < 0.54);
  ring(0.2, -0.16, 0.1, 9);
});

/** Draws the symbol with radius `r`, repeating `text` until every position has a letter. */
export function drawSigil(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, text: string, night: boolean) {
  const letters = [...text.replace(/\s+/g, "")];
  if (!letters.length) return;
  ctx.save();
  ctx.font = `400 ${r * (night ? 0.12 : 0.14)}px Satoshi, system-ui, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = night ? "#f4f1ea" : "#14100c";
  // a pale glow reads at night; in daylight a second dark pass keeps the thin letters solid against the stone
  ctx.shadowColor = night ? "rgba(200,215,255,0.9)" : "#14100c";
  ctx.shadowBlur = r * (night ? 0.04 : 0.012);
  SIGIL.forEach((s, i) => {
    ctx.save();
    ctx.translate(cx + s.x * r, cy + s.y * r);
    ctx.rotate(s.angle);
    ctx.fillText(letters[i % letters.length], 0, 0);
    ctx.restore();
  });
  ctx.restore();
}
