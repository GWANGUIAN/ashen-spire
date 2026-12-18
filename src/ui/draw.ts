// HUD drawing helpers: framed panels, bars, element icons, the cursor. Everything stamps into a pixelfx frame
// in screen space, so it goes through the same composite as the world (unlit, on top).

import { painterFor } from "pixelfx";
import { hexc, mixc } from "../engine/util";
import type { Element } from "../game/types";

export const UI = {
  ink: hexc("#0b0710"),
  panel: hexc("#1a1420"),
  panel2: hexc("#241c2c"),
  edge: hexc("#4a3f58"),
  edgeHi: hexc("#7a6a8c"),
  text: hexc("#f1e6d6"),
  dim: hexc("#9a8ea8"),
  gold: hexc("#ffd35a"),
  red: hexc("#ff4a5a"),
  redD: hexc("#8c1424"),
  hp: [hexc("#ff8a7a"), hexc("#ff4a5a"), hexc("#c42a3a"), hexc("#7a1424")],
  ember: hexc("#ffb347"),
};

export const RARITY_COLOR = { common: hexc("#b6b0c0"), rare: hexc("#6ab0ff"), epic: hexc("#e07bff") } as const;
export const RARITY_NAME = { common: "일반", rare: "희귀", epic: "영웅" } as const;

/** A beveled panel. */
export function panel(f: any, x: number, y: number, w: number, h: number, o: { fill?: number; edge?: number; a?: number } = {}) {
  const P = painterFor(f);
  const a = o.a ?? 1;
  P.rect(x, y, w, h, UI.ink, a);
  P.rect(x + 1, y + 1, w - 2, h - 2, o.edge ?? UI.edge, a);
  P.rect(x + 2, y + 2, w - 4, h - 4, o.fill ?? UI.panel, a);
  P.rect(x + 2, y + 2, w - 4, 1, mixc(o.fill ?? UI.panel, 0xffffffff, 0.12), a);
}

/** A bar with a lagging chip of the last damage. */
export function bar(f: any, x: number, y: number, w: number, h: number, frac: number, chip: number, ramp: number[], back = hexc("#2a1620")) {
  const P = painterFor(f);
  P.rect(x - 1, y - 1, w + 2, h + 2, UI.ink);
  P.rect(x, y, w, h, back);
  const cw = Math.round(w * Math.max(frac, chip));
  if (chip > frac) P.rect(x, y, cw, h, hexc("#fff2e0"));
  const fw = Math.round(w * frac);
  for (let j = 0; j < h; j++) {
    const c = ramp[Math.min(ramp.length - 1, Math.floor((j / h) * ramp.length))];
    P.rect(x, y + j, fw, 1, c);
  }
  if (fw > 0) P.rect(x + fw - 1, y, 1, h, mixc(ramp[0], 0xffffffff, 0.4));
}

// 11 x 11 element glyphs
const GLYPHS: Record<Element, string[]> = {
  fire: ["....a......", "....aa.....", "...aba.....", "...abba..a.", "..abbbba.a.", "..abbcbbaa.", ".abbccbbba.", ".abcccccba.", ".abcccccba.", "..abcccba..", "...aaaaa..."],
  ice: [".....a.....", "..a..a..a..", "...abcba...", "....bcb....", ".a.bcccb.a.", "aaabcccbaaa", ".a.bcccb.a.", "....bcb....", "...abcba...", "..a..a..a..", ".....a....."],
  bolt: ["......aaa..", ".....abba..", "....abba...", "...abba....", "..abbbbbaa.", ".aaabbbba..", "....abba...", "...abba....", "..abba.....", "..aba......", "..aa......."],
  holy: [".....a.....", ".....b.....", "..a..b..a..", "...abcba...", "....ccc....", "abbccccccba", "....ccc....", "...abcba...", "..a..b..a..", ".....b.....", ".....a....."],
  shadow: ["...aaaa....", "..abbbba...", ".abbaa.....", ".abba......", "abba.......", "abba....c..", "abba.......", ".abba......", ".abbaa.....", "..abbbba...", "...aaaa...."],
  poison: [".....a.....", ".....a.....", "....aba....", "....aba....", "...abbba...", "..abbcbba..", "..abcccba..", ".abbcccbba.", ".abbbcbbba.", "..abbbbba..", "...aaaaa..."],
  earth: [".....a.....", "....aba....", "....abba...", "...abbba...", "...abcbba..", "..abbcbbba.", "..abccbbba.", ".abbcccbbba", ".abcccccbba", "aaaaaaaaaaa", "..........."],
  arcane: [".....a.....", ".....b.....", "....aba....", "....bcb....", "aabbcccbbaa", "..abcccba..", "...bcccb...", "..ab.b.ba..", "..b.....b..", ".a.......a.", "..........."],
  phys: ["........aa.", ".......abb.", "......abba.", ".....abba..", "....abba...", "a..abba....", ".aabba.....", "..abba.....", ".acaab.....", "acc..a.....", "cc........."],
};
export const ELEMENT_ICON_PAL: Record<Element, [string, string, string]> = {
  fire: ["#8c1d1c", "#f2701f", "#ffe27a"],
  ice: ["#1f4f94", "#58b4ec", "#d8f4ff"],
  bolt: ["#172a78", "#3f8cff", "#c8f0ff"],
  holy: ["#9a6c18", "#ffd84a", "#fffbe6"],
  shadow: ["#2c1a4a", "#6b2cc0", "#ecc8ff"],
  poison: ["#173a14", "#6cb82a", "#e0ff8a"],
  earth: ["#47321e", "#8e6638", "#dcb47c"],
  arcane: ["#481c88", "#9a48ec", "#ecc8ff"],
  phys: ["#4a5468", "#9aa6ba", "#ffffff"],
};

export function elementIcon(f: any, el: Element, x: number, y: number, a = 1, scale = 1) {
  const P = painterFor(f);
  const [c1, c2, c3] = ELEMENT_ICON_PAL[el];
  P.sprite(GLYPHS[el], { a: c1, b: c2, c: c3 }, x, y, { a, scale });
}

export function cursor(f: any, x: number, y: number, t: number, hot = false) {
  const P = painterFor(f);
  const r = hot ? 5 : 4 + (Math.floor(t * 4) % 2);
  const c = hexc("#ffe9c8"), ink = UI.ink;
  x = Math.round(x);
  y = Math.round(y);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    for (let i = 2; i <= r; i++) {
      P.px(x + dx * i + dy, y + dy * i + dx, ink);
      P.px(x + dx * i - dy, y + dy * i - dx, ink);
    }
    for (let i = 2; i <= r; i++) P.px(x + dx * i, y + dy * i, c);
  }
  P.px(x, y, hexc("#ff7a4a"));
}
