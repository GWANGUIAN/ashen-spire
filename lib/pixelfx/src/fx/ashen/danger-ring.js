// Ashen Spire's own effect: the floor warning before a blow lands. Play it at speed 1 / (seconds of warning):
// the fill reaches the rim at t = 1, the ring flashes white and is gone by t = 1.2.
import { PAL, fit, smooth, ease, TAU, WHITE } from "../../core/index.js";

const D = 1.2, FULL = 1, SY = 0.62;

export const meta = {
  name: "Danger ring",
  desc: "A warning on the floor: a dashed ring that marches round while a translucent fill swells from the middle to the rim, ticks pulsing at eight points, then a white flash as it lands.",
  tags: ["ui", "telegraph", "warning", "ground", "ring", "one-shot"],
  size: [168, 112],
  origin: [84, 60],
  duration: D,
  loop: false,
  fps: 30,
  bg: "ground",
  options: { palette: ["#1a0408", "#4a0a14", "#8c1424", "#d42a30", "#ff5a50", "#ffb0a0"], radius: 36, seed: 1 },
};

const inEllipse = (x, y, r) => (x * x) / (r * r) + (y * y) / (r * r * SY * SY) <= 1;

export function draw(p, t, o) {
  const C = fit(o.palette, 6), R = o.radius;
  const u = Math.min(1, t / FULL);
  const out = t > FULL ? (t - FULL) / (D - FULL) : 0;
  if (out >= 1) return;
  const appear = smooth(0, 0.12, t);
  const pulse = 0.5 + 0.5 * Math.sin(t * TAU * (2 + u * 4));
  // the fill: a translucent swelling ellipse, brighter at its leading edge
  const fr = R * ease.outQuad(u);
  if (fr > 1) {
    for (let y = -Math.ceil(fr * SY); y <= Math.ceil(fr * SY); y++)
      for (let x = -Math.ceil(fr); x <= Math.ceil(fr); x++) {
        if (!inEllipse(x, y, fr)) continue;
        const d = Math.sqrt((x * x) / (fr * fr) + (y * y) / (fr * fr * SY * SY));
        const edge = d > 0.86;
        // the landing frame: one bright beat, then it drains away
        const hero = out > 0 && out < 0.25;
        p.blend(x, y, hero ? (edge ? WHITE : C[5]) : edge ? C[4] : C[2], (hero ? 0.7 : edge ? 0.55 : 0.22 + 0.12 * u) * appear * (1 - out));
      }
  }
  // the rim: dashes marching round, solid once full
  const steps = Math.ceil(R * 5);
  const march = t * 3;
  for (let i = 0; i < steps; i++) {
    const g = (i / steps) * TAU;
    const dash = u >= 1 || ((i / steps) * 18 + march) % 1 < 0.6;
    if (!dash) continue;
    const x = Math.cos(g) * R, y = Math.sin(g) * R * SY;
    const near = Math.sin(g) > 0;
    const c = out > 0 ? WHITE : u > 0.85 && pulse > 0.5 ? C[5] : near ? C[4] : C[3];
    p.dot(x, y, c, appear * (1 - out));
  }
  // ticks at eight points, pointing in
  for (let k = 0; k < 8; k++) {
    const g = (k / 8) * TAU + t * 0.6;
    for (let s = 0; s < 3; s++) {
      const rr = R - 2 - s;
      p.dot(Math.cos(g) * rr, Math.sin(g) * rr * SY, s === 0 ? C[5] : C[4], appear * (1 - out) * (1 - s * 0.25));
    }
  }
  // light: a low pool that tightens and brightens as the blow comes
  p.glow(0, 0, R * 1.1, C[3], (0.08 + 0.22 * u * pulse) * appear * (1 - out));
  // the flash follows the ellipse, not a circle
  if (out > 0) for (let k = 0; k < 16; k++) {
    const g = (k / 16) * TAU;
    p.glow(Math.cos(g) * R, Math.sin(g) * R * SY, 7, k % 2 ? C[5] : WHITE, 0.35 * (1 - out));
  }
}
