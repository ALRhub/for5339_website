// Shared parts of the demonstrator line drawn in process.ts: the hardware, the gripper frame and
// the laminate in side view, and markers for where the process is actuated (KIT green) and where
// it is measured (KIT blue), as in the review talk. Sizes are in units of U, as in the other illustrations.
import { clamp, easeInOut, lerp, mix, type Palette } from './engine';
import { gripper } from './scene';
import { steel, HEAT } from './materials';
import { matchedTools, mirror, shape, type Pt, type Tools } from './laminate';

export const ACT = '#009682'; // KIT green: where an actuator can intervene
export const ACT_TEXT = '#00735f';
export const MEAS = '#4664aa'; // KIT blue: where a measurement is taken
export const MEAS_TEXT = '#2c4583';
export type Kind = 'act' | 'meas';
const RGB: Record<Kind, string> = { act: '0,150,130', meas: '70,100,170' };

export const DENSE = 120; // samples of the mid-surface on each side of the centre
export const ELEMENTS = 20;
export const MARK = 10;

// Slides are read from a distance: exports for talks draw text and markers larger than the website.
let slide = false;
export const setSlide = (v: boolean) => void (slide = v);
export function sizes(U: number) {
  return slide
    ? { label: 0.5 * U, pill: 0.38 * U, icon: 0.2 * U, legend: 0.38 * U, tag: 0.3 * U, title: 0.42 * U, body: 0.33 * U }
    : { label: clamp(0.3 * U, 12, 15), pill: clamp(0.25 * U, 11, 13), icon: clamp(0.13 * U, 6, 8), legend: clamp(0.25 * U, 11, 13),
        tag: clamp(0.22 * U, 10, 12), title: clamp(0.3 * U, 13, 16), body: clamp(0.26 * U, 12, 14) };
}

export function layer(w: number, h: number) {
  const canvas = document.createElement('canvas');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.ceil(w * dpr); canvas.height = Math.ceil(h * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  return { canvas, ctx };
}

export function body(ctx: CanvasRenderingContext2D, path: Path2D, fill: CanvasGradient | string, unit: number) {
  ctx.save(); ctx.translate(unit * 0.055, unit * 0.07);
  ctx.fillStyle = '#84939a'; ctx.fill(path); ctx.restore();
  ctx.fillStyle = fill; ctx.fill(path);
  ctx.save(); ctx.clip(path);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = Math.max(0.45, unit * 0.012);
  ctx.beginPath();
  const cw = ctx.canvas.width / Math.min(window.devicePixelRatio || 1, 2), ch = ctx.canvas.height / Math.min(window.devicePixelRatio || 1, 2);
  for (let y = 0; y < ch; y += unit * 0.14) { ctx.moveTo(0, y); ctx.lineTo(cw, y); }
  ctx.stroke(); ctx.restore();
  ctx.save(); ctx.clip(path); ctx.translate(0, -unit * 0.055);
  ctx.strokeStyle = 'rgba(63,79,86,0.28)'; ctx.lineWidth = unit * 0.09; ctx.stroke(path); ctx.restore();
  ctx.strokeStyle = '#728189'; ctx.lineWidth = Math.max(0.6, unit * 0.018); ctx.stroke(path);
}

export function box(x: number, y: number, w: number, h: number, r = 0) {
  const path = new Path2D(); path.roundRect(x, y, w, h, r); return path;
}

export function screw(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.fillStyle = '#aeb6bc';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#707a82'; ctx.lineWidth = Math.max(0.5, r * 0.15); ctx.stroke();
  ctx.strokeStyle = '#687177'; ctx.lineWidth = Math.max(0.5, r * 0.18);
  ctx.beginPath(); ctx.moveTo(x - r * 0.45, y + r * 0.15); ctx.lineTo(x + r * 0.45, y - r * 0.15); ctx.stroke();
}

// ---------------------------------------------------------------------------------------------
// Geometry of the line: unit U, gripper level, rail, half-length of the blank.
// ---------------------------------------------------------------------------------------------
export type Geo = {
  U: number; level: number; rail: number; hw: number;
  g: Tools; thick: number; depth: number; full: number; top: number;
  matched: { cot: number; bottom: number };
};

export function geometry(w: number, h: number, reserve: number): Geo {
  const U = Math.min((h - 24 - reserve) / 7.2, w / 15);
  const offset = Math.max(0, (h - 24 - reserve - 7.2 * U) / 2);
  const level = offset + 12 + 3.3 * U;
  const rail = level + 2.3 * U;
  const hw = Math.min(1.5 * U, w * 0.07);
  const thick = Math.max(3, 0.13 * U), clear = thick / 2 + Math.max(0.5, 0.02 * U), hold = 0.9 * thick;
  const g: Tools = { cx: 0, top: level + hold, clear, hold, wb: 0.38 * hw, wd: 0.58 * hw, half: hw };
  const depth = 0.37 * hw;
  return { U, level, rail, hw, g, thick, depth, full: depth + hold, top: g.top + clear, matched: matchedTools(g, depth) };
}

/** The formed mid-surface, left end to right end, centred at x. `stroke` 0..full. */
export const formed = (G: Geo, x: number, stroke: number) => mirror(shape(G.g, stroke), x, DENSE);
/** Shift a mid-surface down by dy (negative: the sledge lifts the part). */
export const lowered = (M: Pt[], dy: number) => M.map((q) => ({ ...q, y: q.y + dy }));
/** How far the sledge rises to its upper level, so that a formed part clears the die. */
export const sledgeRise = (G: Geo) => G.full + 0.12 * G.U;

/** Press progress (0..1) at which each sample of the right half first touches the punch (top) and the die (bottom); 2: never. */
export function contactTimes(G: Geo) {
  const top = new Float32Array(DENSE + 1).fill(2), bottom = new Float32Array(DENSE + 1).fill(2);
  for (let k = 0; k <= 60; k++) {
    const u = k / 60;
    formed(G, 0, easeInOut(u) * G.full).slice(DENSE).forEach((q, i) => {
      const onTop = q.tag === 1 || q.tag === 2;
      const onBottom = q.tag === 3 || ((q.tag === 4 || q.tag === 1) && u >= 0.985);
      if (onTop && top[i] > 1) top[i] = u;
      if (onBottom && bottom[i] > 1) bottom[i] = u;
    });
  }
  return { top, bottom };
}

/**
 * Laminate colour by temperature `heat` (0..1): where the laminate touches a tool it cools within
 * `cool` seconds, from the face that touches. `pressed`: seconds since the press started closing.
 */
export function coolingFill(colours: string[], touch: { top: Float32Array; bottom: Float32Array }, heat: number, pressed: number, press: number, cool: number) {
  const cooling = (tt: Float32Array, i: number) => (tt[i] <= 1 ? clamp((pressed - tt[i] * press) / cool) : 0);
  return (f: number, ply: number) => {
    const i = Math.min(DENSE, Math.round(Math.abs(f - DENSE)));
    const d = ply / 3;
    const c = Math.max(cooling(touch.top, i) * lerp(1, 0.35, d), cooling(touch.bottom, i) * lerp(0.35, 1, d));
    return colours[Math.round(clamp(heat * (1 - 0.6 * c)) * 64)];
  };
}

// ---------------------------------------------------------------------------------------------
// Static hardware
// ---------------------------------------------------------------------------------------------
export function drawRail(ctx: CanvasRenderingContext2D, w: number, G: Geo) {
  const { U, rail } = G;
  body(ctx, box(w * 0.03, rail, w * 0.94, U * 0.18, U * 0.025), steel(ctx, rail, 0.18 * U), U);
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(0.5, 0.016 * U);
  ctx.beginPath(); ctx.moveTo(w * 0.03, rail + 0.035 * U); ctx.lineTo(w * 0.97, rail + 0.035 * U); ctx.stroke();
  ctx.fillStyle = '#b8c0c6'; ctx.fillRect(w * 0.03, rail + 0.16 * U, w * 0.94, 0.11 * U);
  ctx.fillStyle = '#8e989f'; ctx.fillRect(w * 0.03, rail + 0.2 * U, w * 0.94, 0.022 * U);
  ctx.fillStyle = '#f7f8f9'; ctx.fillRect(w * 0.03, rail + 0.24 * U, w * 0.94, 0.016 * U);
  if (U > 30) for (let i = 0; i < 17; i++) {
    ctx.fillStyle = '#707a82'; ctx.fillRect(w * (0.045 + i * 0.056), rail + 0.07 * U, 0.1 * U, 0.025 * U);
  }
}

/** A soft contact shadow under a station or the carriage. */
export function shadowSprite(U: number) {
  const { canvas, ctx } = layer(4 * U, 0.6 * U);
  ctx.translate(2 * U, 0.3 * U); ctx.scale(1, 0.15);
  const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 2 * U);
  shade.addColorStop(0, 'rgba(20,24,28,0.15)'); shade.addColorStop(1, 'rgba(20,24,28,0)');
  ctx.fillStyle = shade; ctx.fillRect(-2 * U, -2 * U, 4 * U, 4 * U);
  return canvas;
}

/** A table whose plate top lies at `top`: two legs down to the rail. */
export function drawTable(ctx: CanvasRenderingContext2D, x: number, top: number, G: Geo, half: number) {
  const { U, rail } = G;
  const fill = steel(ctx, top, 1.3 * U);
  for (const side of [-1, 1]) body(ctx, box(x + side * half * 0.8 - U * 0.055, top + 0.08 * U, U * 0.11, rail - top - 0.08 * U), fill, U);
  body(ctx, box(x - half - 0.08 * U, top, 2 * half + 0.16 * U, 0.13 * U, 0.025 * U), fill, U);
}

/** Infrared oven: two steel housings with emitter strips, side uprights. */
export function drawOven(ctx: CanvasRenderingContext2D, ox: number, G: Geo) {
  const { U, level, hw } = G;
  for (const y of [level - 1.15 * U, level + 0.85 * U]) {
    body(ctx, box(ox - hw - 0.15 * U, y, 2 * hw + 0.3 * U, 0.3 * U, 0.05 * U), steel(ctx, y, 0.3 * U), U);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(0.5, 0.015 * U);
    ctx.beginPath(); ctx.moveTo(ox - hw - 0.1 * U, y + 0.035 * U); ctx.lineTo(ox + hw + 0.1 * U, y + 0.035 * U); ctx.stroke();
  }
  for (const side of [-1, 1]) {
    const sx = ox + side * (hw + 0.24 * U);
    body(ctx, box(sx - 0.06 * U, level - 0.9 * U, 0.12 * U, 1.95 * U, 0.025 * U), steel(ctx, level - 0.9 * U, 1.95 * U), U);
    screw(ctx, sx, level - 0.69 * U, 0.045 * U);
    screw(ctx, sx, level + 0.67 * U, 0.045 * U);
  }
  for (const y of [level - 0.85 * U, level + 0.85 * U]) {
    const inside = y < level ? y + 0.01 * U : y - 0.075 * U;
    ctx.fillStyle = '#9ea8ae'; ctx.fillRect(ox - hw * 0.92, inside, 1.84 * hw, 0.055 * U);
    ctx.fillStyle = '#f8f9fa'; ctx.fillRect(ox - hw * 0.88, inside, 1.76 * hw, 0.016 * U);
  }
}

/** The oven's emitters at `glow` 0..1: a heat field and strips coloured by temperature. */
export function drawOvenGlow(ctx: CanvasRenderingContext2D, ox: number, G: Geo, glow: number, colours: string[], sprite: HTMLCanvasElement) {
  const { U, level, hw } = G;
  ctx.save(); ctx.globalAlpha = glow;
  for (const y of [level - 0.72 * U, level + 0.72 * U]) ctx.drawImage(sprite, ox - hw * 1.3, y - 0.7 * U, hw * 2.6, U * 1.4);
  ctx.restore();
  ctx.strokeStyle = colours[Math.round(glow * 64)]; ctx.lineWidth = 0.065 * U;
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const ex = ox - hw + ((i + 0.5) * 2 * hw) / 6;
    for (const y of [level - 0.72 * U, level + 0.72 * U]) { ctx.moveTo(ex - 0.14 * U, y); ctx.lineTo(ex + 0.14 * U, y); }
  }
  ctx.stroke();
}

/** Press frame: two guide columns on feet and a head beam. */
export function drawColumns(ctx: CanvasRenderingContext2D, px: number, G: Geo) {
  const { U, level, hw } = G;
  for (const side of [-1, 1]) {
    const sx = px + side * (hw + 0.38 * U);
    body(ctx, box(sx - 0.085 * U, level - 3.1 * U, 0.17 * U, 4.01 * U, 0.022 * U), steel(ctx, level - 3.1 * U, 4.01 * U), U);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(sx - 0.058 * U, level - 3.07 * U, 0.022 * U, 3.91 * U);
    body(ctx, box(sx - 0.16 * U, level + 0.76 * U, 0.32 * U, 0.18 * U, 0.02 * U), steel(ctx, level + 0.76 * U, 0.18 * U), U);
  }
  body(ctx, box(px - hw - 0.53 * U, level - 3.35 * U, 2 * hw + 1.06 * U, 0.28 * U, 0.035 * U), steel(ctx, level - 3.35 * U, 0.28 * U), U);
  for (const side of [-1, 1]) screw(ctx, px + side * (hw + 0.35 * U), level - 3.21 * U, 0.045 * U);
}

/** The die: a cavity matched to the formed part, on a base plate. */
export function drawDie(ctx: CanvasRenderingContext2D, px: number, G: Geo) {
  const { U, hw, g, top, depth: d, matched } = G;
  const die = new Path2D();
  die.moveTo(px - hw - 0.1 * U, top); die.lineTo(px - g.wd, top);
  die.lineTo(px - matched.bottom, top + d); die.lineTo(px + matched.bottom, top + d);
  die.lineTo(px + g.wd, top); die.lineTo(px + hw + 0.1 * U, top);
  die.lineTo(px + hw + 0.1 * U, top + d + 0.55 * U);
  die.lineTo(px - hw - 0.1 * U, top + d + 0.55 * U); die.closePath();
  ctx.save(); ctx.translate(0.08 * U, 0.08 * U); ctx.fillStyle = '#a7b0b6'; ctx.fill(die); ctx.restore();
  body(ctx, die, steel(ctx, top, d + 0.55 * U), U);
  ctx.strokeStyle = '#a1aab0'; ctx.lineWidth = Math.max(0.6, 0.018 * U);
  ctx.beginPath(); ctx.moveTo(px - hw * 0.93, top + d + 0.41 * U); ctx.lineTo(px + hw * 0.93, top + d + 0.41 * U); ctx.stroke();
  for (const side of [-1, 1]) screw(ctx, px + side * hw * 0.8, top + d + 0.27 * U, 0.055 * U);
  ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(0.7, U * 0.025);
  ctx.beginPath(); ctx.moveTo(px - hw + 0.02 * U, top + 0.03 * U); ctx.lineTo(px - g.wd - 0.02 * hw, top + 0.03 * U);
  ctx.moveTo(px + g.wd + 0.02 * hw, top + 0.03 * U); ctx.lineTo(px + hw - 0.02 * U, top + 0.03 * U); ctx.stroke();
  body(ctx, box(px - hw * 0.86, top + d + 0.57 * U, 1.72 * hw, 0.13 * U, 0.02 * U), steel(ctx, top + d + 0.57 * U, 0.13 * U), U);
}

/** Punch sprite, nose at 1.35 U, walls parallel to the die walls one laminate apart. */
export function punchSprite(G: Geo) {
  const { U, hw, g, depth, matched } = G;
  const clear = g.clear;
  const { canvas, ctx: pc } = layer(2 * hw, 2 * U);
  const nose = g.wb - clear, rise = depth - clear, side = nose + rise * matched.cot, shoulder = 1.35 * U - rise;
  const p = new Path2D();
  p.moveTo(hw - side, shoulder); p.lineTo(hw - nose, 1.35 * U); p.lineTo(hw + nose, 1.35 * U); p.lineTo(hw + side, shoulder);
  p.lineTo(hw + side, 0.04 * U); p.lineTo(hw - side, 0.04 * U); p.closePath();
  body(pc, p, steel(pc, 0, 1.35 * U), U);
  pc.strokeStyle = '#ffffff'; pc.lineWidth = Math.max(0.7, U * 0.025);
  pc.beginPath(); pc.moveTo(hw - side + 0.02 * hw, 0.075 * U); pc.lineTo(hw + side - 0.02 * hw, 0.075 * U); pc.stroke();
  const facet = 0.19 * side;
  pc.fillStyle = 'rgba(135,146,154,0.14)';
  pc.beginPath(); pc.moveTo(hw + side - facet, 0.08 * U); pc.lineTo(hw + side - 0.03 * U, 0.08 * U);
  pc.lineTo(hw + side - 0.03 * U, shoulder); pc.lineTo(hw + nose - 0.03 * U, 1.31 * U);
  pc.lineTo(hw + nose - facet * 0.4, 1.31 * U); pc.lineTo(hw + side - facet, shoulder); pc.closePath(); pc.fill();
  pc.strokeStyle = '#aab3b9'; pc.lineWidth = Math.max(0.5, 0.014 * U);
  pc.beginPath(); pc.moveTo(hw - side + 0.04 * hw, 0.23 * U); pc.lineTo(hw + side - 0.04 * hw, 0.23 * U); pc.stroke();
  for (const dir of [-1, 1]) screw(pc, hw + dir * (side - 0.14 * U), 0.15 * U, 0.038 * U);
  return canvas;
}

/** Punch on its rod; `nose` is the y of the punch nose. */
export function drawPunch(ctx: CanvasRenderingContext2D, sprite: HTMLCanvasElement, px: number, nose: number, G: Geo) {
  const { U, level, hw } = G;
  const rodTop = level - 3.07 * U, punchTop = nose - 1.31 * U;
  ctx.fillStyle = '#98a2aa'; ctx.fillRect(px - 0.085 * U, rodTop, 0.17 * U, Math.max(0, punchTop - rodTop));
  ctx.fillStyle = '#f5f6f7'; ctx.fillRect(px - 0.065 * U, rodTop, 0.035 * U, Math.max(0, punchTop - rodTop));
  ctx.drawImage(sprite, px - hw, nose - 1.35 * U, 2 * hw, 2 * U);
}

/** Lens of a camera: shared by both camera mounts. */
function lens(ctx: CanvasRenderingContext2D, x: number, y: number, U: number) {
  ctx.fillStyle = '#dce2e5'; ctx.beginPath(); ctx.arc(x, y, 0.12 * U, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3f4b50'; ctx.beginPath(); ctx.arc(x, y, 0.079 * U, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#8da49e'; ctx.beginPath(); ctx.arc(x - 0.02 * U, y - 0.025 * U, 0.025 * U, 0, Math.PI * 2); ctx.fill();
}

/** Inspection camera hanging from above, looking down; returns the lens centre. */
export function drawCameraDown(ctx: CanvasRenderingContext2D, ix: number, cam: number, U: number) {
  body(ctx, box(ix - U * 0.055, cam - 0.7 * U, U * 0.11, 0.7 * U), steel(ctx, cam - 0.7 * U, U), U);
  body(ctx, box(ix - 0.4 * U, cam, 0.8 * U, 0.4 * U, 0.06 * U), steel(ctx, cam, U * 0.4), U);
  ctx.fillStyle = '#4f555b'; ctx.fillRect(ix - U * 0.17, cam + 0.4 * U, U * 0.34, U * 0.2);
  ctx.fillStyle = '#8a939b'; ctx.fillRect(ix - U * 0.13, cam + 0.57 * U, U * 0.26, U * 0.035);
  lens(ctx, ix, cam + 0.49 * U, U);
  for (const side of [-1, 1]) screw(ctx, ix + side * 0.3 * U, cam + 0.16 * U, 0.028 * U);
  return { x: ix, y: cam + 0.6 * U };
}

/** A smaller camera on a bracket at a press column, turned to look at (tx, ty); returns the lens. */
export function drawCameraSide(ctx: CanvasRenderingContext2D, x: number, y: number, tx: number, ty: number, U: number) {
  const a = Math.atan2(ty - y, tx - x) - Math.PI / 2; // housing axis points at the target
  body(ctx, box(x - 0.05 * U, y - 0.06 * U, 0.3 * U, 0.12 * U, 0.02 * U), steel(ctx, y - 0.06 * U, 0.12 * U), U); // bracket
  ctx.save(); ctx.translate(x, y); ctx.rotate(a);
  body(ctx, box(-0.26 * U, -0.2 * U, 0.52 * U, 0.34 * U, 0.05 * U), steel(ctx, -0.2 * U, 0.34 * U), U);
  ctx.fillStyle = '#4f555b'; ctx.fillRect(-0.13 * U, 0.14 * U, 0.26 * U, 0.15 * U);
  lens(ctx, 0, 0.22 * U, U * 0.8);
  ctx.restore();
  return { x: x - Math.sin(a) * 0.3 * U, y: y + Math.cos(a) * 0.3 * U };
}

export function scanFill(ctx: CanvasRenderingContext2D, y0: number, y1: number) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, `rgba(${RGB.meas},0.02)`); g.addColorStop(1, `rgba(${RGB.meas},0.22)`);
  return g;
}

/**
 * The camera's view of the part's top face, swept from left to right (`q` 0..1): the scanned area
 * and the scan line, which fades in and out.
 */
export function drawScan(ctx: CanvasRenderingContext2D, eye: { x: number; y: number }, M: Pt[], thick: number, q: number, fill: CanvasGradient, U: number, alpha = 1) {
  const face = (k: number) => M[k].y - thick / 2;
  const sx = lerp(M[0].x, M[M.length - 1].x, clamp(q));
  let j = 1;
  while (j < M.length - 1 && M[j].x < sx) j++;
  const sy = lerp(face(j - 1), face(j), clamp((sx - M[j - 1].x) / Math.max(1e-6, M[j].x - M[j - 1].x)));
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = fill;
  ctx.beginPath(); ctx.moveTo(eye.x, eye.y);
  for (let i = 0; i < j; i++) ctx.lineTo(M[i].x, face(i));
  ctx.lineTo(sx, sy); ctx.closePath(); ctx.fill();
  ctx.globalAlpha *= clamp(Math.min(q, 1 - q) / 0.08);
  ctx.strokeStyle = MEAS; ctx.lineWidth = Math.max(0.8, U * 0.025);
  ctx.beginPath(); ctx.moveTo(eye.x, eye.y); ctx.lineTo(sx, sy); ctx.stroke();
  ctx.restore();
}

/** Radial heat field, reused for emitters and hot parts. */
export function glowSprite(hw: number, U: number) {
  const { canvas, ctx } = layer(hw * 2.6, U * 1.4);
  ctx.translate(hw * 1.3, U * 0.7); ctx.scale(hw * 1.3, U * 0.7);
  const heat = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  heat.addColorStop(0, 'rgba(242,193,78,0.4)'); heat.addColorStop(0.45, 'rgba(228,87,46,0.12)'); heat.addColorStop(1, 'rgba(228,87,46,0)');
  ctx.fillStyle = heat; ctx.fillRect(-1, -1, 2, 2);
  return canvas;
}

export const heatColours = () =>
  Array.from({ length: 65 }, (_, i) => (i < 32 ? mix(HEAT[0], HEAT[1], i / 32) : mix(HEAT[1], HEAT[2], (i - 32) / 32)));

/**
 * Carriage on the rail, upright and the near rail of the gripper frame at x; the two gripper mounts
 * slide along the frame to `mounts`.
 */
export function drawCarriage(ctx: CanvasRenderingContext2D, x: number, G: Geo, fill: CanvasGradient, shadow: HTMLCanvasElement, mounts: number[]) {
  const { U, level, rail, hw } = G;
  const arm = hw + 0.42 * U;
  ctx.drawImage(shadow, x - arm - 0.75 * U, rail - 0.1 * U, 1.5 * U, U * 0.3);
  body(ctx, box(x - arm - 0.36 * U, rail - 0.31 * U, 0.72 * U, 0.3 * U, 0.045 * U), fill, U);
  for (const side of [-1, 1]) {
    const wx = x - arm + side * 0.22 * U;
    ctx.fillStyle = '#505b62'; ctx.beginPath(); ctx.arc(wx, rail - 0.08 * U, 0.105 * U, 0, Math.PI * 2); ctx.fill();
    screw(ctx, wx, rail - 0.08 * U, 0.045 * U);
  }
  body(ctx, box(x - arm - 0.055 * U, level - 0.24 * U, 0.11 * U, rail - level - 0.1 * U), fill, U);
  body(ctx, box(x - arm, level - 0.24 * U, 2 * arm, 0.13 * U, 0.02 * U), fill, U);
  ctx.strokeStyle = '#f9fafb'; ctx.lineWidth = Math.max(0.5, U * 0.015);
  ctx.beginPath(); ctx.moveTo(x - arm + 0.04 * U, level - 0.21 * U); ctx.lineTo(x + arm - 0.04 * U, level - 0.21 * U); ctx.stroke();
  for (const ax of mounts) {
    body(ctx, box(ax - 0.06 * U, level - 0.24 * U, 0.12 * U, 0.3 * U), fill, U);
    screw(ctx, ax, level - 0.14 * U, 0.04 * U);
  }
}

/** Gripper glyphs at both ends of the laminate, coloured by how strongly they act now. */
export function drawGrippers(ctx: CanvasRenderingContext2D, ends: { x: number; y: number }[], U: number, colour: string) {
  const gs = U * 0.48;
  gripper(ctx, ends[0].x - gs * 0.28, ends[0].y, gs, 270, colour);
  gripper(ctx, ends[1].x + gs * 0.28, ends[1].y, gs, 90, colour);
}

/** Outline of the nominal part, dashed; drawn behind the part, so only the deviation shows. */
export function nominalOutline(ctx: CanvasRenderingContext2D, M: Pt[], thick: number, U: number, alpha: number) {
  const N = M.map((_, i) => {
    const a = M[Math.max(i - 1, 0)], b = M[Math.min(i + 1, M.length - 1)];
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: -(b.y - a.y) / l, y: (b.x - a.x) / l };
  });
  const path = new Path2D();
  M.forEach((q, i) => path[i ? 'lineTo' : 'moveTo'](q.x - N[i].x * thick / 2, q.y - N[i].y * thick / 2));
  for (let i = M.length - 1; i >= 0; i--) path.lineTo(M[i].x + N[i].x * thick / 2, M[i].y + N[i].y * thick / 2);
  path.closePath();
  ctx.save(); ctx.globalAlpha *= alpha;
  ctx.setLineDash([0.12 * U, 0.09 * U]); ctx.strokeStyle = '#3d4449'; ctx.lineWidth = Math.max(0.8, 0.022 * U);
  ctx.stroke(path); ctx.restore();
}

/**
 * Warpage of the released part, with the sign pattern of the T1 measurements: the bottom bows one
 * way (its middle lifts off the table) and the walls move the other way; the flanges follow the
 * walls. `amount` 0..1; about 1 mm on the real part, strongly exaggerated here so it shows.
 */
export function warped(M: Pt[], cx: number, G: Geo, amount: number): Pt[] {
  const yb = Math.max(...M.map((q) => q.y));
  const half = M.filter((q) => q.y > yb - 0.3).reduce((m, q) => Math.max(m, Math.abs(q.x - cx)), 0);
  const rise = 0.04 * G.U * amount, lean = (1.25 * rise) / half;
  const edge = M.reduce((m, q) => (Math.abs(q.x - cx - G.g.wd) < Math.abs(m.x - cx - G.g.wd) ? q : m));
  const rot = (q: { x: number; y: number }, o: { x: number; y: number }, a: number) => ({
    x: o.x + (q.x - o.x) * Math.cos(a) - (q.y - o.y) * Math.sin(a),
    y: o.y + (q.x - o.x) * Math.sin(a) + (q.y - o.y) * Math.cos(a),
  });
  return M.map((q) => {
    const d = q.x - cx, s = Math.sign(d);
    if (Math.abs(d) <= half) return { ...q, y: q.y - rise * (1 - (d / half) ** 2) };
    const corner = { x: cx + s * half, y: yb };
    let r = rot(q, corner, s * lean);
    if (Math.abs(d) > G.g.wd) r = rot(r, rot({ x: cx + s * G.g.wd, y: edge.y }, corner, s * lean), -0.7 * s * lean);
    return { ...q, x: r.x, y: r.y };
  });
}

// ---------------------------------------------------------------------------------------------
// Markers
// ---------------------------------------------------------------------------------------------
/** Round marker symbol: a double arrow for actuation, a gauge for measurement. */
export function icon(ctx: CanvasRenderingContext2D, kind: Kind, x: number, y: number, r: number, fill?: string) {
  ctx.save();
  ctx.fillStyle = fill ?? (kind === 'act' ? ACT : MEAS);
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#ffffff'; ctx.fillStyle = '#ffffff'; ctx.lineWidth = Math.max(1, r * 0.17); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (kind === 'act') {
    const a = r * 0.52, head = r * 0.3;
    ctx.beginPath(); ctx.moveTo(x - a, y); ctx.lineTo(x + a, y); ctx.stroke();
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(x + s * (a + r * 0.06), y); ctx.lineTo(x + s * (a - head), y - head * 0.85); ctx.lineTo(x + s * (a - head), y + head * 0.85); ctx.closePath(); ctx.fill();
    }
  } else {
    const cy = y + r * 0.2, rr = r * 0.55;
    ctx.beginPath(); ctx.arc(x, cy, rr, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    const na = -Math.PI * 0.27;
    ctx.beginPath(); ctx.moveTo(x, cy); ctx.lineTo(x + Math.cos(na) * rr * 0.85, cy + Math.sin(na) * rr * 0.85); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, cy, r * 0.12, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

export type Box = { x0: number; x1: number; y0: number; y1: number; y: number };

const pillMetrics = (size: number) => ({ h: size * 1.7, ir: size * 0.56, padL: size * 0.28, gap: size * 0.4, padR: size * 0.62 });

export function pillWidth(ctx: CanvasRenderingContext2D, text: string, p: Palette, size: number) {
  const { ir, padL, gap, padR } = pillMetrics(size);
  ctx.font = `600 ${size}px ${p.font}`;
  return padL + 2 * ir + gap + ctx.measureText(text).width + padR;
}

/** A labelled marker: symbol and the actuator or measured quantity. `lit` 0..1 while it is in use. */
export function pill(ctx: CanvasRenderingContext2D, kind: Kind, text: string, x: number, y: number, p: Palette, size: number, anchor: 'left' | 'right' | 'center', alpha: number, lit = 0): Box {
  ctx.save();
  const { h, ir, padL, gap } = pillMetrics(size);
  const w = pillWidth(ctx, text, p, size);
  const x0 = anchor === 'left' ? x : anchor === 'right' ? x - w : x - w / 2, y0 = y - h / 2;
  const colour = kind === 'act' ? ACT : MEAS;
  ctx.globalAlpha *= alpha;
  const r = new Path2D(); r.roundRect(x0, y0, w, h, h / 2);
  ctx.fillStyle = '#ffffff'; ctx.fill(r);
  ctx.fillStyle = `rgba(${RGB[kind]},${0.1 + 0.2 * lit})`; ctx.fill(r);
  ctx.strokeStyle = colour; ctx.lineWidth = Math.max(1, size * (0.08 + 0.06 * lit)); ctx.stroke(r);
  icon(ctx, kind, x0 + padL + ir, y, ir);
  ctx.fillStyle = kind === 'act' ? ACT_TEXT : MEAS_TEXT; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(text, x0 + padL + 2 * ir + gap, y + size * 0.04);
  ctx.restore();
  return { x0, x1: x0 + w, y0, y1: y0 + h, y };
}

export function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, p: Palette,
  o: { size: number; weight?: number; color?: string; align?: CanvasTextAlign; baseline?: CanvasTextBaseline }) {
  ctx.font = `${o.weight ?? 500} ${o.size}px ${p.font}`;
  ctx.fillStyle = o.color ?? p.ink2; ctx.textAlign = o.align ?? 'left'; ctx.textBaseline = o.baseline ?? 'alphabetic';
  ctx.fillText(s, x, y);
}

/** What the two symbols mean, top left. */
export function legend(ctx: CanvasRenderingContext2D, x: number, y: number, p: Palette, U: number) {
  const s = sizes(U), r = s.legend * 0.55;
  let cx = x + r;
  for (const [k, name] of [['act', 'Actuation'], ['meas', 'Measurement']] as [Kind, string][]) {
    icon(ctx, k, cx, y, r);
    text(ctx, name, cx + r * 1.6, y + s.legend * 0.04, p, { size: s.legend, weight: 550, color: p.ink2, baseline: 'middle' });
    ctx.font = `550 ${s.legend}px ${p.font}`;
    cx += r * 1.6 + ctx.measureText(name).width + r * 2.6;
  }
}

/** Width of the legend, to place it at the right edge. */
export function legendWidth(ctx: CanvasRenderingContext2D, p: Palette, U: number) {
  const s = sizes(U), r = s.legend * 0.55;
  ctx.font = `550 ${s.legend}px ${p.font}`;
  return r * 6.8 + ctx.measureText('Actuation').width + ctx.measureText('Measurement').width;
}
