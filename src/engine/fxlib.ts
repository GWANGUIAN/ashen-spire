// The pixelfx library as the game sees it: every effect module by id, live instances with a speed and a layer,
// and a blitter that draws an effect through a small scratch frame so it can be flashed, tinted or outlined
// (enemies are pixelfx critters; a hit makes them flash white like any sprite).

import { createFrame, clearFrame, createFx, actTiming } from "pixelfx";

const modules = import.meta.glob(["../../lib/pixelfx/src/fx/*/*.js", "!**/_lib.js", "!**/index.js", "!**/categories.js"], { eager: true }) as Record<string, any>;
const BY_ID: Record<string, any> = {};
for (const [path, mod] of Object.entries(modules)) {
  const m = path.match(/fx\/([^/]+)\/([^/]+)\.js$/);
  if (m && mod?.meta) BY_ID[`${m[1]}/${m[2]}`] = mod;
}

export function fxMod(id: string): any {
  const m = BY_ID[id];
  if (!m) throw new Error(`pixelfx effect not found: ${id}`);
  return m;
}
export const fxIds = () => Object.keys(BY_ID);
export const timingOf = (id: string) => actTiming(fxMod(id));

export type Layer = "world" | "ui";

export interface FxOpts {
  x: number;
  y: number;
  flip?: boolean;
  angle?: number;
  seed?: number;
  palette?: string[];
  light?: number;
  [k: string]: any;
}

/** A playing effect. */
export class FxInst {
  fx: any;
  speed: number;
  layer: Layer;
  /** Follow something that moves: the effect's origin is put at follow.x + dx, follow.y + dy every frame. */
  follow: { x: number; y: number; dead?: boolean } | null = null;
  dx = 0;
  dy = 0;
  /** Draw it in front of every entity regardless of depth. */
  top = false;
  /** Depth for sorting among entities (feet y); effects without one draw by their own back/front layers. */
  killAt = Infinity;
  age = 0;
  dead = false;
  /** Point light that rides with the effect: [r, g, b], radius, strength, fading over the effect's life. */
  glow: { c: [number, number, number]; r: number; k: number } | null = null;
  constructor(id: string | any, o: FxOpts, speed = 1, layer: Layer = "world") {
    const mod = typeof id === "string" ? fxMod(id) : id;
    this.fx = createFx(mod, o);
    this.speed = speed;
    this.layer = layer;
  }
  get o() {
    return this.fx.options;
  }
  get meta() {
    return this.fx.meta;
  }
  get t() {
    return this.fx.t;
  }
  /** Progress 0..1 for one-shots (loops report their loop phase). */
  get u() {
    const d = this.fx.meta.duration ?? 1;
    return this.fx.meta.loop ? (this.fx.t % d) / d : Math.min(1, this.fx.t / d);
  }
  update(dt: number) {
    this.age += dt;
    if (this.follow) {
      this.o.x = this.follow.x + this.dx;
      this.o.y = this.follow.y + this.dy;
      if (this.follow.dead) this.stop();
    }
    this.fx.update(dt * this.speed);
    if (this.age >= this.killAt) this.stop();
    if (this.fx.done()) this.dead = true;
  }
  stop() {
    this.fx.stop();
  }
  /** Stop after `s` more seconds. */
  stopIn(s: number) {
    this.killAt = this.age + s;
    return this;
  }
}

// ---- drawing an effect through a scratch frame, with a flash, a tint, an outline and a fade

const scratch = new Map<string, any>();
function scratchFor(w: number, h: number) {
  const k = w + "x" + h;
  let f = scratch.get(k);
  if (!f) scratch.set(k, (f = createFrame(w, h)));
  return f;
}

export interface BlitStyle {
  flash?: number; // 0..1 toward white
  tint?: number; // ABGR color mixed in by tintK
  tintK?: number;
  outline?: number; // ABGR outline color, 0 for none
  alpha?: number; // dithered visibility 0..1
  lightK?: number;
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

/**
 * Draw `inst` (its origin at its own o.x, o.y in world space) into `frame` through a scratch frame the size of the
 * effect's canvas, so the result can be restyled. `pad` adds room for effects that wander past their declared size.
 */
export function blitFx(frame: any, inst: FxInst, st: BlitStyle = {}, pad = 8) {
  const meta = inst.meta, [w, h] = meta.size, [ox, oy] = meta.origin;
  const S = scratchFor(w + pad * 2, h + pad * 2);
  // mirrored effects put their origin on the other side
  const flip = !!inst.o.flip;
  const lx = flip ? w - ox : ox;
  S.ox = Math.round(inst.o.x) - lx - pad;
  S.oy = Math.round(inst.o.y) - oy - pad;
  clearFrame(S);
  inst.fx.draw(S);
  blitFrame(frame, S, st);
  return S;
}

/** Copy one frame's pixels into another at their world positions, restyled. */
export function blitFrame(frame: any, S: any, st: BlitStyle = {}) {
  const FW = frame.w, FH = frame.h, C = frame.color, L = frame.light;
  const dx0 = S.ox - frame.ox, dy0 = S.oy - frame.oy;
  const flash = st.flash ?? 0, tintK = st.tintK ?? 0, tint = st.tint ?? 0, alpha = st.alpha ?? 1, outline = st.outline ?? 0, lk = st.lightK ?? 1;
  const SC = S.color, SL = S.light, SW = S.w, SH = S.h;
  for (let y = 0; y < SH; y++) {
    const fy = y + dy0;
    if (fy < 0 || fy >= FH) continue;
    for (let x = 0; x < SW; x++) {
      const fx = x + dx0;
      if (fx < 0 || fx >= FW) continue;
      const si = y * SW + x;
      let c = SC[si];
      const fi = fy * FW + fx;
      if (c) {
        if (alpha < 1 && alpha <= BAYER[((fy & 3) << 2) | (fx & 3)]) continue;
        if (tintK > 0) c = mixKeepA(c, tint, tintK);
        if (flash > 0) c = mixKeepA(c, 0xffffffff, flash);
        const a = c >>> 24;
        if (a === 255 || !C[fi]) C[fi] = c;
        else {
          const k = a / 255, d = C[fi];
          const ch = (n: number) => Math.round(((c >>> n) & 255) * k + ((d >>> n) & 255) * (1 - k));
          C[fi] = ((Math.max(a, d >>> 24) << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)) >>> 0;
        }
      } else if (outline) {
        // a 1 px rim around opaque pixels
        const op = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < SW && yy < SH && SC[yy * SW + xx] >>> 24 > 200;
        if (op(x - 1, y) || op(x + 1, y) || op(x, y - 1) || op(x, y + 1)) {
          if (alpha < 1 && alpha <= BAYER[((fy & 3) << 2) | (fx & 3)]) continue;
          C[fi] = outline;
        }
      }
      const l = SL[si];
      if (l & 0xffffff) addLight(L, fi, l, lk * alpha);
    }
  }
}

export function mixKeepA(c: number, t: number, u: number) {
  const ch = (s: number) => Math.round(((c >>> s) & 255) * (1 - u) + ((t >>> s) & 255) * u);
  return (((c >>> 24) << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)) >>> 0;
}

export function addLight(L: Uint32Array, i: number, l: number, k = 1) {
  const d = L[i];
  const r = Math.min(255, (d & 255) + (l & 255) * k) | 0;
  const g = Math.min(255, ((d >>> 8) & 255) + ((l >>> 8) & 255) * k) | 0;
  const b = Math.min(255, ((d >>> 16) & 255) + ((l >>> 16) & 255) * k) | 0;
  L[i] = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
}
