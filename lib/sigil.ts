// The symbols behind the judge, written entirely in the letters of completed actions. Each action gets
// its own shape. The flying overlay and the 3D courtroom share these positions.
export type Slot = { x: number; y: number; angle: number }; // x and y are in units of the symbol's radius

function shape(build: (kit: {
  ring: (cx: number, cy: number, r: number, n: number, keep?: (x: number, y: number) => boolean) => void;
  line: (x1: number, y1: number, x2: number, y2: number, n: number) => void;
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
  const line = (x1: number, y1: number, x2: number, y2: number, n: number) => {
    for (let i = 0; i < n; i++) put(x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n, Math.atan2(y2 - y1, x2 - x1));
  };
  build({ ring, line, put });
  return slots;
}

/** The corners of a regular polygon, joined by lines of letters. */
function polygon(line: (x1: number, y1: number, x2: number, y2: number, n: number) => void, sides: number, r: number, turn: number, n: number) {
  const at = (i: number) => [Math.cos((i / sides) * Math.PI * 2 + turn) * r, Math.sin((i / sides) * Math.PI * 2 + turn) * r];
  for (let i = 0; i < sides; i++) line(at(i)[0], at(i)[1], at(i + 1)[0], at(i + 1)[1], n);
}

export const SHAPES: Slot[][] = [
  // 1. the eclipse: a sun with a crescent moon across it
  shape(({ ring, put }) => {
    ring(0, 0, 1, 74);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
      for (const d of i % 2 ? [0.7, 0.8] : [0.68, 0.77, 0.86]) put(Math.cos(a) * d, Math.sin(a) * d, a);
    }
    const inMoon = (x: number, y: number) => Math.hypot(x - 0.14, y + 0.1) < 0.43;
    ring(0, 0, 0.54, 42, (x, y) => !inMoon(x, y));
    ring(0.14, -0.1, 0.43, 34, (x, y) => Math.hypot(x, y) < 0.54);
    ring(0.2, -0.16, 0.1, 9);
  }),
  // 2. the watching eye in a triangle
  shape(({ ring, line, put }) => {
    polygon(line, 3, 1.15, -Math.PI / 2, 30);
    for (const side of [1, -1]) {
      for (let i = 0; i <= 18; i++) {
        const x = -0.5 + i / 18;
        put(x, 0.08 + side * 0.25 * (1 - (x / 0.5) ** 2), side * x * -1);
      }
    }
    ring(0, 0.08, 0.15, 14);
  }),
  // 3. the sand spiral
  shape(({ put }) => {
    for (let t = 0; ; ) {
      const r = 0.08 + t * 0.052;
      if (r > 1.08) break;
      put(Math.cos(t) * r, Math.sin(t) * r, t + Math.PI / 2);
      t += 0.105 / Math.max(r, 0.14);
    }
  }),
  // 4. the eight-pointed star
  shape(({ ring, line }) => {
    polygon(line, 4, 1.08, -Math.PI / 2, 22);
    polygon(line, 4, 1.08, -Math.PI / 4, 22);
    ring(0, 0, 0.38, 28);
    ring(0, 0, 0.12, 10);
  }),
  // 5. the water drop within diamonds
  shape(({ ring, line }) => {
    polygon(line, 4, 1.1, -Math.PI / 2, 26);
    polygon(line, 4, 0.7, -Math.PI / 2, 17);
    line(0, -0.45, 0.24, 0.1, 9);
    line(0, -0.45, -0.24, 0.1, 9);
    ring(0, 0.12, 0.24, 22, (_x, y) => y >= 0.09);
  }),
];

/** Draws the symbol with radius `r`, repeating `text` until every position has a letter. */
export function drawSigil(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, text: string, night: boolean, kind: number) {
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
  SHAPES[kind % SHAPES.length].forEach((s, i) => {
    ctx.save();
    ctx.translate(cx + s.x * r, cy + s.y * r);
    ctx.rotate(s.angle);
    ctx.fillText(letters[i % letters.length], 0, 0);
    ctx.restore();
  });
  ctx.restore();
}
