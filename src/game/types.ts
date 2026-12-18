// Shared game vocabulary: elements, hits, and the palettes that make an element readable at a glance.

import { PAL } from "pixelfx";
import { hexc } from "../engine/util";

export type Element = "phys" | "fire" | "ice" | "bolt" | "holy" | "shadow" | "poison" | "earth" | "arcane";

export const ELEMENT_PAL: Record<Element, string[]> = {
  phys: PAL.metal,
  fire: PAL.fire,
  ice: PAL.ice,
  bolt: PAL.electric,
  holy: PAL.holy,
  shadow: PAL.arcane,
  poison: PAL.poison,
  earth: PAL.earth,
  arcane: PAL.arcane,
};

/** Number color for damage of each element. */
export const ELEMENT_COLOR: Record<Element, number> = {
  phys: hexc("#f4efe6"),
  fire: hexc("#ffae35"),
  ice: hexc("#9bdcff"),
  bolt: hexc("#c8f0ff"),
  holy: hexc("#fff09a"),
  shadow: hexc("#c684ff"),
  poison: hexc("#a8e04a"),
  earth: hexc("#dcb47c"),
  arcane: hexc("#ecc8ff"),
};

export const ELEMENT_LIGHT: Record<Element, [number, number, number]> = {
  phys: [255, 240, 220],
  fire: [255, 150, 60],
  ice: [120, 200, 255],
  bolt: [140, 190, 255],
  holy: [255, 230, 150],
  shadow: [170, 90, 255],
  poison: [140, 230, 80],
  earth: [220, 170, 110],
  arcane: [190, 120, 255],
};

export const ELEMENT_NAME: Record<Element, string> = {
  phys: "물리",
  fire: "화염",
  ice: "냉기",
  bolt: "번개",
  holy: "신성",
  shadow: "암흑",
  poison: "독",
  earth: "대지",
  arcane: "비전",
};

export type StatusKind = "burn" | "chill" | "shock" | "poison" | "root" | "vuln";

export interface Hit {
  dmg: number;
  el: Element;
  /** Knockback direction (normalized) and strength in px/s. */
  kx?: number;
  ky?: number;
  kb?: number;
  /** Global hit-stop in seconds and screen shake (px). */
  stop?: number;
  shake?: number;
  status?: { kind: StatusKind; power: number; dur: number };
  /** Can't crit, doesn't trigger on-hit effects (damage over time, reflections). */
  dot?: boolean;
  crit?: boolean;
  /** Source tag for upgrades: "attack", "skill", "dash", ... */
  tag?: string;
  from?: any;
  /** Ignore the target's invulnerability frames. */
  pierceInvuln?: boolean;
}
