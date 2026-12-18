// Characters built on pixelfx's posed skeleton (src/core/rig.js): a pose is a few numbers for hands and feet, the
// rig solves and shades the body. The game recolors the neutral mannequin into its own cast and draws gaits,
// idles and the attack tracks that the melee effects carry in their `act`.

import { posed, poseAt, READY, DUMMY_PAL } from "pixelfx";
import { hexc, mixc } from "../engine/util";
import { addLight } from "../engine/fxlib";

export type Pose = Record<string, any>;

/** A palette for the mannequin: shell A (lit) .. D (dark), core E..G, seam J, ink k, glowing mark m. */
export interface Skin {
  A: string;
  B: string;
  C: string;
  D: string;
  E: string;
  F: string;
  G: string;
  J: string;
  k: string;
  m: string;
  /** Glow of the mark pixels (eyes, core), as light. */
  glow?: number;
}

export const SKINS = {
  hero: { A: "#e9ddc6", B: "#bba98e", C: "#86735f", D: "#594a40", E: "#b2343f", F: "#7c2232", G: "#4c1426", J: "#2b0f1c", k: "#110b12", m: "#ffb347", glow: 0.9 },
  thrall: { A: "#9aa58a", B: "#717c64", C: "#4f5846", D: "#343b30", E: "#4c3e5a", F: "#372c44", G: "#251c30", J: "#191320", k: "#0b090e", m: "#9dff6a", glow: 0.8 },
  brute: { A: "#c9906a", B: "#a06848", C: "#744832", D: "#4d2f22", E: "#5a5050", F: "#423a3c", G: "#2c2628", J: "#1c1719", k: "#0e0a0b", m: "#ff6a3a", glow: 1 },
  cultist: { A: "#8a6bb8", B: "#664c92", C: "#48346c", D: "#2f2248", E: "#2c2436", F: "#201a2a", G: "#16121e", J: "#0f0c14", k: "#08060b", m: "#e07bff", glow: 1 },
  knight: { A: "#d6dbe6", B: "#a2abbd", C: "#6f7a90", D: "#485166", E: "#3a2a5c", F: "#2a1e44", G: "#1c1430", J: "#140e22", k: "#09070f", m: "#c896ff", glow: 1.1 },
} satisfies Record<string, Skin>;

const BASE = Object.fromEntries(Object.entries(DUMMY_PAL as Record<string, string>).map(([k, v]) => [k, hexc(v)]));
const maps = new WeakMap<Skin, Map<number, number>>();
function mapFor(s: Skin) {
  let m = maps.get(s);
  if (!m) {
    m = new Map();
    for (const k of ["A", "B", "C", "D", "E", "F", "G", "J", "k", "m"] as const) m.set(BASE[k], hexc(s[k]));
    maps.set(s, m);
  }
  return m;
}

export interface RigStyle {
  flash?: number;
  tint?: number;
  tintK?: number;
  alpha?: number;
  outline?: number;
  /** Draw the figure as light only: after-images. */
  asLight?: number; // strength
  lightColor?: number;
  scale?: number;
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const markKey = (s: Skin) => hexc(s.m);

/** Draw a pose with its feet at world (x, y). */
export function drawPose(frame: any, pose: Pose, x: number, y: number, flip: boolean, skin: Skin, st: RigStyle = {}) {
  const r = posed(pose);
  const map = mapFor(skin), mark = markKey(skin);
  const C = frame.color, L = frame.light, FW = frame.w, FH = frame.h;
  const X = Math.round(x) - frame.ox + (flip ? -Math.round(pose.x ?? 0) : Math.round(pose.x ?? 0));
  const Y = Math.round(y) - frame.oy + Math.round(pose.y ?? 0);
  const alpha = st.alpha ?? 1, flash = st.flash ?? 0, tintK = st.tintK ?? 0;
  const k = st.scale ?? 1;
  const n = r.n, xs = r.xs, ys = r.ys, col = r.color;
  const glow = (skin.glow ?? 0) * 255;
  if (st.asLight !== undefined) {
    const lc = st.lightColor ?? 0xffffffff, a = st.asLight;
    for (let i = 0; i < n; i++) {
      const px = flip ? X - xs[i] - 1 : X + xs[i], py = Y + ys[i];
      if (px < 0 || py < 0 || px >= FW || py >= FH) continue;
      addLight(L, py * FW + px, lc, a);
    }
    return;
  }
  for (let i = 0; i < n; i++) {
    for (let sy = 0; sy < k; sy++)
      for (let sx = 0; sx < k; sx++) {
        const lx = xs[i] * k + sx, ly = ys[i] * k + sy;
        const px = flip ? X - lx - 1 : X + lx, py = Y + ly;
        if (px < 0 || py < 0 || px >= FW || py >= FH) continue;
        if (alpha < 1 && alpha <= BAYER[((py & 3) << 2) | (px & 3)]) continue;
        let c = col[i] >>> 0;
        c = map.get(c) ?? c;
        const isMark = c === mark;
        if (tintK > 0) c = mixc(c, st.tint ?? 0xffffffff, tintK);
        if (flash > 0) c = mixc(c, 0xffffffff, flash);
        const j = py * FW + px;
        C[j] = c;
        if (isMark && glow) addLight(L, j, c, glow / 255 * 0.6);
      }
  }
  if (st.outline) {
    // a colored rim, for elites
    const o = st.outline;
    const has = new Set<number>();
    for (let i = 0; i < n; i++) has.add(((ys[i] + 64) << 8) | (xs[i] + 64));
    for (let i = 0; i < n; i++)
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = xs[i] + dx, ny = ys[i] + dy;
        if (has.has(((ny + 64) << 8) | (nx + 64))) continue;
        const px = flip ? X - nx - 1 : X + nx, py = Y + ny;
        if (px < 0 || py < 0 || px >= FW || py >= FH) continue;
        C[py * FW + px] = o;
      }
  }
}

/** Bounds of a pose (local, feet at 0, 0). */
export function poseBounds(pose: Pose) {
  const r = posed(pose);
  return { x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1 };
}

// ---- the gaits

const SW = { weapon: "sword", sa: 0.38 };

/** Weapon at rest, breathing. */
export function idlePose(t: number, weapon = "sword"): Pose {
  const up = Math.floor(t * 2.2) & 1;
  const base = weapon === "none" ? { ...READY } : { ...READY, weapon, fx: 11, fy: -15, sa: weapon === "spear" ? 1.35 : 0.38 };
  if (weapon === "hammer") Object.assign(base, { fx: 8, fy: -16, sa: 1.2, two: false });
  return { ...base, crouch: (base.crouch ?? 0) + up, fy: base.fy + up, by: base.by + up };
}

/** A run at 12 fps steps: feet scissor, the body bobs and leans into it. */
export function runPose(t: number, weapon = "sword", speed = 1): Pose {
  const ph = Math.floor(t * 12 * speed) % 6;
  const a = (ph / 6) * Math.PI * 2;
  const s = Math.sin(a), c = Math.cos(a);
  const lift = (v: number) => Math.max(0, v) * 5;
  const bob = Math.abs(s) > 0.5 ? 0 : 1;
  const p: Pose = {
    lean: 3,
    crouch: 2 + bob,
    ffx: 2 + s * 7,
    ffy: -4 - lift(c),
    fbx: 1 - s * 7,
    fby: -4 - lift(-c),
    bx: 4 - s * 5,
    by: -17 + bob,
    fx: 12 + s * 2,
    fy: -17 + bob,
  };
  if (weapon !== "none") Object.assign(p, SW, { weapon, sa: weapon === "spear" ? 1.1 : 0.25 });
  if (weapon === "hammer") Object.assign(p, { sa: 1.4 });
  return p;
}

export function dashPose(weapon = "sword"): Pose {
  return { lean: 8, crouch: 6, ffx: 9, ffy: -3, fbx: -9, fby: -6, fx: 6, fy: -16, bx: -6, by: -20, weapon, sa: -0.25, ghost: true };
}
export function castPose(k: number, weapon = "sword"): Pose {
  // the free hand thrown forward, the blade kept low and back
  return { lean: 2 + k * 2, crouch: 4, bx: 15, by: -27 + k * 2, fx: -2, fy: -14, weapon, sa: -0.9, ffx: 7, fbx: -8 };
}
export function hurtPose(): Pose {
  return { lean: -5, crouch: 3, hx: -2, hy: 1, fx: -4, fy: -18, bx: 2, by: -22, ffx: 3, fbx: -6, weapon: "sword", sa: 1.2 };
}
export function deadPose(u: number): Pose {
  return { lean: -6 - u * 6, crouch: 6 + u * 12, fx: -10, fy: -6, bx: 8, by: -6, ffx: 9, ffy: -2, fbx: -8, fby: -2 };
}

/** The pose a melee effect's act puts the body in at time t (seconds from the effect's own start). */
export function actPose(mod: any, t: number): Pose {
  const track = mod.act?.poses;
  if (!track) return idlePose(0);
  return poseAt(track, t);
}
