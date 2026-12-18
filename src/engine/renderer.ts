// The screen: a 480 x 270 pixelfx frame scaled up by whole pixels. The world is drawn into `frame` (color plus
// additive light), lit by a coarse light map (ambient + point lights + the glow every effect gives off), dithered
// into steps so the light reads as pixel art, and then the unlit `ui` frame goes on top.

import { createFrame, clearFrame } from "pixelfx";
import { W, H, BAYER4, clamp } from "./util";

export interface PointLight {
  x: number;
  y: number;
  r: number;
  c: [number, number, number]; // 0..255
  k: number;
}

const CELL = 4;
const GW = W / CELL + 2;
const GH = Math.ceil(H / CELL) + 2;

export class Renderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  img: ImageData;
  out: Uint32Array;
  frame: any = createFrame(W, H);
  ui: any = createFrame(W, H);
  /** Screen-space overlay (HUD, menus): never scrolls. */
  hud: any = createFrame(W, H);
  lights: PointLight[] = [];
  ambient: [number, number, number] = [0.32, 0.3, 0.4];
  /** How strongly the glow of effects lights up their surroundings. */
  fxLightK = 1.25;
  scale = 2;
  flash = 0;
  flashColor: [number, number, number] = [255, 255, 255];
  hurt = 0; // red vignette 0..1
  vignette = 0.55;
  private lm = new Float32Array(GW * GH * 3);
  private tmp = new Float32Array(GW * GH * 3);
  private vig = new Float32Array(GW * GH);
  private rowL = new Float32Array(GW * 3);

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false })!;
    this.img = this.ctx.createImageData(W, H);
    this.out = new Uint32Array(this.img.data.buffer);
    for (let gy = 0; gy < GH; gy++)
      for (let gx = 0; gx < GW; gx++) {
        const u = (gx * CELL) / W - 0.5, v = (gy * CELL) / H - 0.5;
        const d = Math.sqrt(u * u * 1.1 + v * v * 1.6);
        this.vig[gy * GW + gx] = 1 - clamp((d - 0.32) / 0.45) ** 1.6;
      }
    this.resize();
    addEventListener("resize", () => this.resize());
  }

  resize() {
    const s = Math.max(1, Math.floor(Math.min(innerWidth / W, innerHeight / H)));
    // a fractional fallback for screens smaller than 2x, still pixelated
    const fit = Math.min(innerWidth / W, innerHeight / H);
    this.scale = fit >= 2 ? s : fit;
    this.canvas.style.width = `${Math.floor(W * this.scale)}px`;
    this.canvas.style.height = `${Math.floor(H * this.scale)}px`;
  }

  begin(camX: number, camY: number) {
    const f = this.frame;
    f.ox = Math.round(camX);
    f.oy = Math.round(camY);
    clearFrame(f);
    clearFrame(this.ui);
    clearFrame(this.hud);
    this.ui.ox = f.ox;
    this.ui.oy = f.oy;
    this.lights.length = 0;
  }

  light(x: number, y: number, r: number, c: [number, number, number], k = 1) {
    this.lights.push({ x, y, r, c, k });
  }

  /** Light map: ambient, point lights and the blurred glow of effects, per 4 px cell. */
  private buildLightMap() {
    const lm = this.lm, f = this.frame, [ar, ag, ab] = this.ambient;
    const ox = f.ox, oy = f.oy;
    // effect glow, summed per cell
    const t = this.tmp;
    t.fill(0);
    const L = f.light;
    for (let y = 0; y < H; y++) {
      const gy = ((y / CELL) | 0) + 1;
      for (let x = 0; x < W; x++) {
        const l = L[y * W + x];
        if (!(l & 0xffffff)) continue;
        const j = (gy * GW + ((x / CELL) | 0) + 1) * 3;
        t[j] += l & 255;
        t[j + 1] += (l >>> 8) & 255;
        t[j + 2] += (l >>> 16) & 255;
      }
    }
    blur(t, 3);
    blur(t, 3);
    const fk = this.fxLightK / (CELL * CELL * 255) * 2.2;
    for (let i = 0, n = GW * GH; i < n; i++) {
      lm[i * 3] = ar + t[i * 3] * fk;
      lm[i * 3 + 1] = ag + t[i * 3 + 1] * fk;
      lm[i * 3 + 2] = ab + t[i * 3 + 2] * fk;
    }
    for (const p of this.lights) {
      const cx = (p.x - ox) / CELL + 1, cy = (p.y - oy) / CELL + 1, rr = p.r / CELL;
      const x0 = Math.max(0, Math.floor(cx - rr)), x1 = Math.min(GW - 1, Math.ceil(cx + rr));
      const y0 = Math.max(0, Math.floor(cy - rr)), y1 = Math.min(GH - 1, Math.ceil(cy + rr));
      if (x0 > x1 || y0 > y1) continue;
      const kr = (p.c[0] / 255) * p.k, kg = (p.c[1] / 255) * p.k, kb = (p.c[2] / 255) * p.k, inv = 1 / rr;
      for (let gy = y0; gy <= y1; gy++)
        for (let gx = x0; gx <= x1; gx++) {
          const dx = gx - cx, dy = (gy - cy) * 1.25;
          const d = Math.sqrt(dx * dx + dy * dy) * inv;
          if (d >= 1) continue;
          const fall = (1 - d) * (1 - d);
          const j = (gy * GW + gx) * 3;
          lm[j] += kr * fall;
          lm[j + 1] += kg * fall;
          lm[j + 2] += kb * fall;
        }
    }
    const v = this.vig, vk = this.vignette;
    for (let i = 0, n = GW * GH; i < n; i++) {
      const m = 1 - vk * (1 - v[i]);
      lm[i * 3] *= m;
      lm[i * 3 + 1] *= m;
      lm[i * 3 + 2] *= m;
    }
  }

  present() {
    this.buildLightMap();
    const f = this.frame, C = f.color, L = f.light, out = this.out, lm = this.lm, row = this.rowL;
    const STEPS = 12;
    const hurt = this.hurt, flash = this.flash, [fr, fg, fb] = this.flashColor;
    for (let y = 0; y < H; y++) {
      // light for this pixel row, interpolated between cell rows
      const gyf = y / CELL + 1 - 0.5, gy = Math.max(0, Math.floor(gyf)), vy = gyf - gy, gy2 = Math.min(GH - 1, gy + 1);
      for (let gx = 0; gx < GW; gx++) {
        const a = (gy * GW + gx) * 3, b = (gy2 * GW + gx) * 3;
        row[gx * 3] = lm[a] + (lm[b] - lm[a]) * vy;
        row[gx * 3 + 1] = lm[a + 1] + (lm[b + 1] - lm[a + 1]) * vy;
        row[gx * 3 + 2] = lm[a + 2] + (lm[b + 2] - lm[a + 2]) * vy;
      }
      const by = (y & 3) << 2, yn = y / H - 0.5;
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        const gxf = x / CELL + 1 - 0.5, gx = Math.floor(gxf), vx = gxf - gx, j = gx * 3;
        const d = BAYER4[by | (x & 3)];
        let lr = row[j] + (row[j + 3] - row[j]) * vx;
        let lg = row[j + 1] + (row[j + 4] - row[j + 1]) * vx;
        let lb = row[j + 2] + (row[j + 5] - row[j + 2]) * vx;
        // light in held steps, dithered between them
        lr = Math.floor(lr * STEPS + d) / STEPS;
        lg = Math.floor(lg * STEPS + d) / STEPS;
        lb = Math.floor(lb * STEPS + d) / STEPS;
        const c = C[i];
        const ca = c >>> 24;
        let r = (c & 255) * (ca / 255), g = ((c >>> 8) & 255) * (ca / 255), b = ((c >>> 16) & 255) * (ca / 255);
        r *= lr;
        g *= lg;
        b *= lb;
        const l = L[i];
        if (l & 0xffffff) {
          r += l & 255;
          g += (l >>> 8) & 255;
          b += (l >>> 16) & 255;
        }
        if (hurt > 0) {
          const xn = x / W - 0.5, e = Math.max(0, Math.sqrt(xn * xn + yn * yn * 1.4) - 0.28) * 2.6 * hurt;
          if (e > d * 0.5) {
            r = r * (1 - e * 0.5) + 150 * e;
            g *= 1 - e * 0.7;
            b *= 1 - e * 0.6;
          }
        }
        if (flash > 0) {
          r += (fr - r) * flash;
          g += (fg - g) * flash;
          b += (fb - b) * flash;
        }
        out[i] = (255 << 24) | ((b > 255 ? 255 : b) << 16) | ((g > 255 ? 255 : g) << 8) | (r > 255 ? 255 : r);
      }
    }
    // the unlit overlays: damage numbers in the world, then the HUD and menus
    overlay(out, this.ui);
    overlay(out, this.hud);
    this.ctx.putImageData(this.img, 0, 0);
  }
}

function overlay(out: Uint32Array, fr: any) {
    const U = fr.color, UL = fr.light;
    for (let i = 0, n = W * H; i < n; i++) {
      const c = U[i], l = UL[i];
      if (!c && !(l & 0xffffff)) continue;
      let o = out[i];
      if (c) {
        const a = c >>> 24;
        if (a === 255) o = c;
        else {
          const k = a / 255, q = 1 - k;
          const cr = ((c & 255) * k + (o & 255) * q) | 0;
          const cg = (((c >>> 8) & 255) * k + ((o >>> 8) & 255) * q) | 0;
          const cb = (((c >>> 16) & 255) * k + ((o >>> 16) & 255) * q) | 0;
          o = (255 << 24) | (cb << 16) | (cg << 8) | cr;
        }
      }
      if (l & 0xffffff) {
        const r = Math.min(255, (o & 255) + (l & 255)), g = Math.min(255, ((o >>> 8) & 255) + ((l >>> 8) & 255)), b = Math.min(255, ((o >>> 16) & 255) + ((l >>> 16) & 255));
        o = (255 << 24) | (b << 16) | (g << 8) | r;
      }
      out[i] = o >>> 0;
    }
}

/** Box blur of a 3-channel cell grid, in place, horizontal then vertical. */
function blur(a: Float32Array, r: number) {
  const tmp = new Float32Array(Math.max(GW, GH) * 3);
  for (let y = 0; y < GH; y++) {
    for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let x = -r; x <= r; x++) s += a[(y * GW + Math.max(0, Math.min(GW - 1, x))) * 3 + c];
      for (let x = 0; x < GW; x++) {
        tmp[x * 3 + c] = s / (2 * r + 1);
        s += a[(y * GW + Math.min(GW - 1, x + r + 1)) * 3 + c] - a[(y * GW + Math.max(0, x - r)) * 3 + c];
      }
    }
    for (let x = 0; x < GW * 3; x++) a[y * GW * 3 + x] = tmp[x];
  }
  for (let x = 0; x < GW; x++) {
    for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let y = -r; y <= r; y++) s += a[(Math.max(0, Math.min(GH - 1, y)) * GW + x) * 3 + c];
      for (let y = 0; y < GH; y++) {
        tmp[y * 3 + c] = s / (2 * r + 1);
        s += a[(Math.min(GH - 1, y + r + 1) * GW + x) * 3 + c] - a[(Math.max(0, y - r) * GW + x) * 3 + c];
      }
    }
    for (let y = 0; y < GH; y++) for (let c = 0; c < 3; c++) a[(y * GW + x) * 3 + c] = tmp[y * 3 + c];
  }
}
