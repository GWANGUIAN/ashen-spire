// Korean and Latin pixel text with the Galmuri pixel fonts (SIL OFL 1.1, by Lee Minseo): each string is rasterized
// once at the font's native size, thresholded to hard pixels and cached, then stamped into a frame like a sprite.

import g11 from "galmuri/dist/Galmuri11.woff2?url";
import g11b from "galmuri/dist/Galmuri11-Bold.woff2?url";
import g9 from "galmuri/dist/Galmuri9.woff2?url";
import g7 from "galmuri/dist/Galmuri7.woff2?url";

export type Font = "s" | "m" | "b" | "xs"; // 9 px, 11 px, 11 px bold, 7 px

const SPEC: Record<Font, { family: string; size: number; h: number; base: number }> = {
  xs: { family: "Galmuri7", size: 8, h: 9, base: 7 },
  s: { family: "Galmuri9", size: 10, h: 11, base: 9 },
  m: { family: "Galmuri11", size: 12, h: 13, base: 11 },
  b: { family: "Galmuri11Bold", size: 12, h: 13, base: 11 },
};

export async function loadFonts() {
  const faces = [new FontFace("Galmuri11", `url(${g11})`), new FontFace("Galmuri11Bold", `url(${g11b})`), new FontFace("Galmuri9", `url(${g9})`), new FontFace("Galmuri7", `url(${g7})`)];
  await Promise.all(
    faces.map(async (f) => {
      try {
        (document as any).fonts.add(await f.load());
      } catch (e) {
        console.warn("font failed", e);
      }
    }),
  );
}

interface Glyphs {
  w: number;
  h: number;
  m: Uint8Array;
}
const cache = new Map<string, Glyphs>();
let cv: HTMLCanvasElement | null = null;
let cx: CanvasRenderingContext2D | null = null;

function raster(str: string, font: Font): Glyphs {
  const key = font + "|" + str;
  let g = cache.get(key);
  if (g) return g;
  const sp = SPEC[font];
  if (!cv) {
    cv = document.createElement("canvas");
    cx = cv.getContext("2d", { willReadFrequently: true })!;
  }
  cx!.font = `${sp.size}px ${sp.family}`;
  const w = Math.max(1, Math.ceil(cx!.measureText(str).width));
  const h = sp.h;
  cv.width = w + 2;
  cv.height = h + 2;
  cx!.font = `${sp.size}px ${sp.family}`;
  cx!.textBaseline = "alphabetic";
  cx!.fillStyle = "#fff";
  cx!.clearRect(0, 0, cv.width, cv.height);
  cx!.fillText(str, 0, sp.base);
  const d = cx!.getImageData(0, 0, w, h).data;
  const m = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) m[i] = d[i * 4 + 3] > 110 ? 1 : 0;
  g = { w, h, m };
  if (cache.size > 800) cache.clear();
  cache.set(key, g);
  return g;
}

export function textWidth(str: string, font: Font = "m") {
  return raster(str, font).w;
}
export const lineHeight = (font: Font = "m") => SPEC[font].h;

export interface TextStyle {
  font?: Font;
  align?: "left" | "center" | "right";
  outline?: number; // ABGR
  shadow?: number;
  alpha?: number;
  /** Fill per glyph pixel row: a vertical gradient (top to bottom colors). */
  grad?: number[];
  scale?: number;
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

/** Stamp text into a frame's color buffer at screen-space (x, y) = top-left (or top-center / top-right). */
export function drawText(frame: any, str: string, x: number, y: number, color: number, st: TextStyle = {}) {
  if (!str) return 0;
  const g = raster(str, st.font ?? "m");
  const k = st.scale ?? 1;
  const gw = g.w * k;
  const left = Math.round(st.align === "center" ? x - gw / 2 : st.align === "right" ? x - gw : x);
  const top = Math.round(y);
  const C = frame.color, FW = frame.w, FH = frame.h, a = st.alpha ?? 1;
  const put = (px: number, py: number, c: number) => {
    for (let j = 0; j < k; j++)
      for (let i = 0; i < k; i++) {
        const X = left + px * k + i, Y = top + py * k + j;
        if (X < 0 || Y < 0 || X >= FW || Y >= FH) continue;
        if (a < 1 && a <= BAYER[((Y & 3) << 2) | (X & 3)]) continue;
        C[Y * FW + X] = c;
      }
  };
  if (st.outline !== undefined)
    for (let yy = -1; yy <= g.h; yy++)
      for (let xx = -1; xx <= g.w; xx++) {
        if (at(g, xx, yy)) continue;
        if (at(g, xx - 1, yy) || at(g, xx + 1, yy) || at(g, xx, yy - 1) || at(g, xx, yy + 1) || at(g, xx - 1, yy - 1) || at(g, xx + 1, yy + 1) || at(g, xx + 1, yy - 1) || at(g, xx - 1, yy + 1)) put(xx, yy, st.outline);
      }
  if (st.shadow !== undefined) for (let yy = 0; yy <= g.h; yy++) for (let xx = 0; xx <= g.w; xx++) if (at(g, xx - 1, yy - 1) && !at(g, xx, yy)) put(xx, yy, st.shadow);
  for (let yy = 0; yy < g.h; yy++) {
    const c = st.grad ? st.grad[Math.min(st.grad.length - 1, Math.floor((yy / g.h) * st.grad.length))] : color;
    for (let xx = 0; xx < g.w; xx++) if (g.m[yy * g.w + xx]) put(xx, yy, c);
  }
  return gw;
}
const at = (g: Glyphs, x: number, y: number) => x >= 0 && y >= 0 && x < g.w && y < g.h && g.m[y * g.w + x] === 1;

/** Word-wrap Korean or Latin text to a pixel width (Korean wraps at spaces, then anywhere). */
export function wrap(str: string, width: number, font: Font = "s"): string[] {
  const out: string[] = [];
  for (const para of str.split("\n")) {
    let line = "";
    for (const word of para.split(" ")) {
      const t = line ? line + " " + word : word;
      if (textWidth(t, font) <= width) line = t;
      else {
        if (line) out.push(line);
        line = word;
        while (textWidth(line, font) > width) {
          let i = line.length - 1;
          while (i > 1 && textWidth(line.slice(0, i), font) > width) i--;
          out.push(line.slice(0, i));
          line = line.slice(i);
        }
      }
    }
    out.push(line);
  }
  return out;
}
