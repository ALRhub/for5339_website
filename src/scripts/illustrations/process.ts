// The demonstrator process in side view: a carriage on a linear axis carries the tape laminate in
// its gripper frame from pick-up to the infrared oven and the press. The press forms it as in T2 and
// M4: the laminate hangs from the grippers above the die and keeps its length while the punch forms
// it, so the grippers slide inwards (draw-in). The part cools in the closed tool; the carriage lifts
// it out (demoulding) and sets it down at the inspection station, where the free part warps a little
// and is scanned. Colour shows the laminate temperature. Markers under each step say what is
// actuated there (the grippers, during forming) and what is measured (the deformation after forming,
// the warpage after demoulding).
import { clamp, easeInOut, lerp, mix, register, type Palette } from './engine';
import { drawLaminate, type Pt } from './laminate';
import { HEAT, steel } from './materials';
import {
  DENSE, drawCameraDown, drawCameraSide, drawCarriage, drawColumns, drawDie, drawGrippers, drawOven, drawPunch, drawRail,
  drawScan, drawTable, ELEMENTS, formed, geometry, glowSprite, heatColours, icon, layer, legend, lowered, MARK,
  nominalOutline, pill, pillWidth, punchSprite, scanFill, shadowSprite, sizes, sledgeRise, text, warped, ACT, type Geo,
  type Kind,
} from './demonstrator';

const K = {
  appear: 0.6, toOven: 1.0, heat: 1.6, toPress: 0.55, approach: 0.45, press: 0.7, cool: 1.1, open: 0.5, scanForm: 1.3,
  raise: 0.6, toDemould: 1.0, lower: 0.5, release: 0.4, warp: 1.0, scanWarp: 1.5, rest: 1.3, fade: 0.6,
};
type Key = keyof typeof K;
const START = {} as Record<Key, number>;
export const CYCLE = (Object.keys(K) as Key[]).reduce((t, k) => ((START[k] = t), t + K[k]), 0);
const STATIONS = [0.145, 0.38, 0.615, 0.88];
const NAMES = ['Pick up', 'Heat', 'Form', 'Demould'];
type Phase = ReturnType<typeof phase>;
const MARKERS: { kind: Kind; word: string; lit: (ph: Phase) => number }[][] = [
  [], [],
  [{ kind: 'act', word: 'grippers', lit: (ph) => ph.act }, { kind: 'meas', word: 'deformation', lit: (ph) => ph.measForm }],
  [{ kind: 'meas', word: 'warpage', lit: (ph) => ph.measWarp }],
];
const COOL = 0.5;

type S = {
  G: Geo; hardware: HTMLCanvasElement; punch: HTMLCanvasElement; glow: HTMLCanvasElement; shadow: HTMLCanvasElement;
  steel: CanvasGradient; scan: CanvasGradient; heatColours: string[];
  touchTop: Float32Array; touchBottom: Float32Array;
  pressEye: { x: number; y: number }; inspectEye: { x: number; y: number };
  labelY: number; rise: number;
};

function phase(t: number) {
  const u = ((t % CYCLE) + CYCLE) % CYCLE;
  const q = (k: Key) => clamp((u - START[k]) / K[k]);
  const e = (k: Key) => easeInOut(q(k));
  const pos = e('toOven') + e('toPress') + e('toDemould');
  const station = Math.round(pos);
  return {
    pos,
    // the laminate leaves the oven above melt temperature and cools mainly in the closed tool
    heat: q('heat') - 0.1 * q('toPress') - 0.1 * q('approach') - 0.2 * q('press') - 0.42 * q('cool') - 0.04 * q('open')
      - 0.04 * q('scanForm') - 0.03 * q('raise') - 0.04 * q('toDemould') - 0.03 * q('warp'),
    approach: e('approach'), formed: e('press'), open: e('open'),
    up: e('raise') - e('lower'), // sledge at its upper level: the part is lifted out of the die
    release: e('release'), warp: e('warp'),
    scanForm: u >= START.scanForm && u < START.raise ? q('scanForm') : -1,
    scanWarp: u >= START.scanWarp ? q('scanWarp') : -1,
    alpha: q('appear') * (1 - q('fade')),
    pressed: u - START.press,
    act: q('approach') * (1 - clamp(q('cool') / 0.4)),
    measForm: clamp(q('scanForm') / 0.15) * (1 - clamp(q('raise') / 0.5)),
    measWarp: clamp(q('scanWarp') / 0.12),
    station: u >= START.raise ? 3 : Math.abs(pos - station) < 0.05 ? station : -1,
  };
}

export const processLine = {
  still: START.rest + 0.3,
  cycle: CYCLE,
  size: [1200, 540] as [number, number],
  setup(w: number, h: number): S {
    const G = geometry(w, h, 10);
    const { U, level, rail, hw, thick, full } = G;
    const X = (i: number) => STATIONS[i] * w;
    const { canvas: hardware, ctx } = layer(w, h);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const shadow = shadowSprite(U);
    for (const i of [0, 2, 3]) ctx.drawImage(shadow, X(i) - 2 * U, rail - 0.5 * U, 4 * U, 0.6 * U);
    drawRail(ctx, w, G);

    // pick-up table with three cold blanks
    drawTable(ctx, X(0), level + 0.72 * U, G, hw);
    for (let i = 0; i < 3; i++) {
      const by = level + 0.72 * U - thick / 2 - i * (thick + 0.03 * U);
      const flat: Pt[] = Array.from({ length: 2 * DENSE + 1 }, (_, k) => ({ x: X(0) + ((k - DENSE) / DENSE) * hw, y: by, tag: 0 }));
      drawLaminate(ctx, flat, DENSE, { thick, scale: U / 55, elements: ELEMENTS, mark: MARK, fill: () => HEAT[0] });
    }
    drawOven(ctx, X(1), G);
    drawColumns(ctx, X(2), G);
    drawDie(ctx, X(2), G);
    // camera on the press column that sees the formed part once the punch is up
    const sx = X(2) + hw + 0.38 * U;
    const pressEye = drawCameraSide(ctx, sx - 0.33 * U, level - 1.45 * U, X(2) - 0.1 * hw, level + 0.3 * U, U);

    // inspection station: a table the formed part is set down on and the scanner above it
    const part = formed(G, X(3), full);
    drawTable(ctx, X(3), Math.max(...part.map((q) => q.y)) + thick / 2, G, 0.78 * hw);
    const inspectEye = drawCameraDown(ctx, X(3), level - 2.1 * U, U);

    const touchTop = new Float32Array(DENSE + 1).fill(2), touchBottom = new Float32Array(DENSE + 1).fill(2);
    for (let k = 0; k <= 60; k++) {
      const u = k / 60;
      formed(G, 0, easeInOut(u) * full).slice(DENSE).forEach((q, i) => {
        const onTop = q.tag === 1 || q.tag === 2;
        const onBottom = q.tag === 3 || ((q.tag === 4 || q.tag === 1) && u >= 0.985);
        if (onTop && touchTop[i] > 1) touchTop[i] = u;
        if (onBottom && touchBottom[i] > 1) touchBottom[i] = u;
      });
    }
    const s = sizes(U);
    return {
      G, hardware, punch: punchSprite(G), glow: glowSprite(hw, U), shadow, steel: steel(ctx, level - 0.3 * U, rail - level + 0.3 * U),
      scan: scanFill(ctx, level - 1.6 * U, level + full), heatColours: heatColours(), touchTop, touchBottom, pressEye, inspectEye,
      labelY: rail + 0.3 * U + s.label * 0.85, rise: sledgeRise(G),
    };
  },
  draw(ctx: CanvasRenderingContext2D, w: number, h: number, t: number, s: S, p: Palette) {
    const ph = phase(t);
    const { G } = s;
    const { U, level, hw, full, thick } = G;
    const X = (i: number) => STATIONS[i] * w;
    const i0 = Math.min(Math.floor(ph.pos), 3);
    const x = lerp(X(i0), X(Math.min(i0 + 1, 3)), ph.pos - i0);
    const sz = sizes(U);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.drawImage(s.hardware, 0, 0, w, h);

    // oven emitters glow while the blank heats
    const glow = ph.heat * clamp(1 - Math.max(0, Math.abs(ph.pos - 1) - 0.02) / 0.3);
    ctx.globalAlpha = glow;
    for (const y of [level - 0.72 * U, level + 0.72 * U]) ctx.drawImage(s.glow, X(1) - hw * 1.3, y - 0.7 * U, hw * 2.6, U * 1.4);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = s.heatColours[Math.round(glow * 64)]; ctx.lineWidth = 0.065 * U;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const ex = X(1) - hw + ((i + 0.5) * 2 * hw) / 6;
      for (const y of [level - 0.72 * U, level + 0.72 * U]) { ctx.moveTo(ex - 0.14 * U, y); ctx.lineTo(ex + 0.14 * U, y); }
    }
    ctx.stroke();

    const raised = level - 1.75 * U, touch = level - G.g.clear;
    const nose = ph.open > 0 ? lerp(touch + full, raised, ph.open) : lerp(raised, touch, ph.approach) + full * ph.formed;
    drawPunch(ctx, s.punch, X(2), nose, G);

    // The part stays in the gripper frame until it is set down; once free, it warps a little.
    const lift = s.rise * ph.up;
    const nominal = lowered(formed(G, x, full * ph.formed), -lift);
    const M = ph.warp > 0 ? warped(nominal, x, G, ph.warp) : nominal;
    const out = 0.3 * U * ph.release; // opened grippers move away from the part
    const ends = [nominal[0], nominal[nominal.length - 1]];
    const grip = [{ x: ends[0].x - out, y: ends[0].y }, { x: ends[1].x + out, y: ends[1].y }];

    if (ph.scanForm >= 0) drawScan(ctx, s.pressEye, M, thick, ph.scanForm, s.scan, U);
    if (ph.scanWarp >= 0) drawScan(ctx, s.inspectEye, M, thick, ph.scanWarp, s.scan, U, ph.alpha);

    ctx.globalAlpha = ph.alpha;
    drawCarriage(ctx, x, { ...G, level: level - lift }, s.steel, s.shadow, [grip[0].x - 0.2 * U, grip[1].x + 0.2 * U]);
    ctx.globalAlpha = ph.alpha * ph.heat * 0.6;
    ctx.drawImage(s.glow, x - hw * 1.3, level - lift + (full * ph.formed) / 2 - U * 0.35, hw * 2.6, U * 0.7);
    ctx.globalAlpha = ph.alpha;
    const cooling = (tt: Float32Array, i: number) => (tt[i] <= 1 ? clamp((ph.pressed - tt[i] * K.press) / COOL) : 0);
    const fill = (f: number, ply: number) => {
      const i = Math.min(DENSE, Math.round(Math.abs(f - DENSE)));
      const d = ply / 3;
      const cool = Math.max(cooling(s.touchTop, i) * lerp(1, 0.35, d), cooling(s.touchBottom, i) * lerp(0.35, 1, d));
      return s.heatColours[Math.round(clamp(ph.heat * (1 - 0.6 * cool)) * 64)];
    };
    if (ph.warp > 0) nominalOutline(ctx, nominal, thick, U, ph.warp);
    drawLaminate(ctx, M, DENSE, { thick, scale: U / 55, elements: ELEMENTS, mark: MARK, fill });
    drawGrippers(ctx, grip, U, mix(p.ink2, ACT, ph.act));

    // symbols in the scene where something acts or measures right now
    const pulse = 0.75 + 0.25 * Math.sin(t * 7);
    ctx.globalAlpha = ph.alpha * ph.act * pulse;
    for (const side of [-1, 1]) icon(ctx, 'act', X(2) + side * (hw - 0.08 * U), level - 0.62 * U, 0.2 * U);
    ctx.globalAlpha = ph.alpha * ph.measForm;
    icon(ctx, 'meas', X(2) + hw + 0.85 * U, level - 1.45 * U, 0.2 * U);
    ctx.globalAlpha = ph.alpha * ph.measWarp;
    icon(ctx, 'meas', X(3) + 0.75 * U, level - 1.9 * U, 0.2 * U);
    ctx.globalAlpha = 1;

    // step names with what is actuated and measured there; the words stack where a row would not fit
    const markerY = s.labelY + 0.26 * U + sz.pill * 0.85;
    const gap = 0.2 * U;
    const widths = MARKERS.map((ms) => ms.map((m) => pillWidth(ctx, m.word, p, sz.pill)));
    const row = (i: number) => widths[i].reduce((a, b) => a + b, 0) + gap * Math.max(0, widths[i].length - 1);
    const stack = STATIONS.some((f, i) => i > 0 && STATIONS[i - 1] * w + row(i - 1) / 2 + gap > f * w - row(i) / 2);
    STATIONS.forEach((f, i) => {
      const active = ph.station === i;
      text(ctx, NAMES[i], f * w, s.labelY, p, { size: sz.label, weight: active ? 650 : 500, color: active ? p.ink : p.ink2, align: 'center' });
      let mx = f * w - row(i) / 2, my = markerY;
      MARKERS[i].forEach((m, k) => {
        const lit = m.lit(ph);
        const half = widths[i][k] / 2 + 0.1 * U; // stacked words stay inside the frame
        if (stack) pill(ctx, m.kind, m.word, clamp(f * w, half, w - half), my, p, sz.pill, 'center', 0.55 + 0.45 * lit, lit);
        else pill(ctx, m.kind, m.word, mx, markerY, p, sz.pill, 'left', 0.55 + 0.45 * lit, lit);
        mx += widths[i][k] + gap; my += 1.7 * sz.pill + 0.12 * U;
      });
    });
    ctx.save(); ctx.textAlign = 'left';
    legend(ctx, w * 0.03, 12 + sz.legend * 0.6, p, U);
    ctx.restore();
  },
};

register('process', processLine);
