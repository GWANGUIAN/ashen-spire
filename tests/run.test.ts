import { describe, it, expect } from "vitest";
import { Run, BOSS_DEPTH } from "../src/game/run";

describe("Run.choices", () => {
  it("always offers a way forward before the boss", () => {
    for (let seed = 1; seed < 40; seed++) {
      const run = new Run(seed, "fireball");
      for (let d = 1; d < BOSS_DEPTH; d++) {
        const ch = run.choices(d);
        expect(ch.length).toBeGreaterThanOrEqual(1);
        expect(ch.length).toBeLessThanOrEqual(3);
      }
    }
  });
  it("leads to the boss on the last floor", () => {
    const run = new Run(3, "fireball");
    const ch = run.choices(BOSS_DEPTH - 1);
    expect(ch.every((c) => c.kind === "boss")).toBe(true);
  });
  it("starts the hero with the chosen spell", () => {
    const run = new Run(1, "iceLance");
    expect(run.player.skills[0]?.id).toBe("iceLance");
  });
});
