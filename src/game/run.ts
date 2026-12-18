// A climb: the seed, the depth, the gold, the hero carried from room to room, and what each room holds.

import { Rand } from "../engine/util";
import { Player } from "./player";
import { Room, THEMES, type RoomKind, type Reward, type Door } from "./room";
import type { World } from "./world";
import { ENEMIES } from "./enemies";
import { RewardOrb, Chest, Fountain, ShopItem, type RewardKind } from "./props";
import { Boss } from "./boss";

export const BOSS_DEPTH = 10;

export class Run {
  seed: number;
  rng: Rand;
  depth = 0;
  gold = 0;
  shards = 0;
  kills = 0;
  time = 0;
  roomsCleared = 0;
  player: Player;
  current: { kind: RoomKind; reward: Reward } = { kind: "start", reward: "none" };
  won = false;

  constructor(seed: number, starter: string) {
    this.seed = seed;
    this.rng = new Rand(seed);
    this.player = new Player();
    this.player.skills[0] = { id: starter, lvl: 1, cd: 0 };
  }

  themeFor(depth: number) {
    if (depth >= BOSS_DEPTH) return THEMES.crown;
    if (depth >= 7) return THEMES.forge;
    if (depth >= 4) return THEMES.frost;
    return THEMES.ash;
  }

  /** The doors out of the room at `depth`. */
  choices(depth: number): { kind: RoomKind; reward: Reward }[] {
    const R = this.rng, next = depth + 1;
    if (next >= BOSS_DEPTH) return [{ kind: "boss", reward: "none" }];
    if (next === BOSS_DEPTH - 1) return [{ kind: "fountain", reward: "none" }, { kind: "shop", reward: "none" }];
    if (next === 1) return [{ kind: "combat", reward: "skill" }, { kind: "combat", reward: "power" }];
    const out: { kind: RoomKind; reward: Reward }[] = [];
    const combatReward = (): Reward => R.weighted([["skill", next <= 6 ? 1.1 : 0.6], ["power", 1.4], ["gold", 0.5], ["heal", 0.45]] as const);
    if (next === 4 || next === 7) out.push({ kind: "shop", reward: "none" });
    const n = R.chance(0.35) ? 3 : 2;
    while (out.length < n) {
      const k: RoomKind = R.weighted([
        ["combat", 3],
        ["elite", next >= 3 ? 1.1 : 0],
        ["treasure", next >= 3 ? 0.45 : 0],
        ["fountain", next >= 4 ? 0.35 : 0],
      ] as const);
      if ((k === "treasure" || k === "fountain") && out.some((o) => o.kind === k)) continue;
      out.push({ kind: k, reward: k === "combat" ? combatReward() : k === "elite" ? "power" : "none" });
    }
    // never two identical doors
    if (out.length === 2 && out[0].kind === out[1].kind && out[0].reward === out[1].reward) out[1].reward = out[0].reward === "power" ? "skill" : "power";
    return R.shuffle(out);
  }

  makeRoom(kind: RoomKind): Room {
    const size = kind === "boss" ? "l" : kind === "shop" || kind === "fountain" || kind === "treasure" || kind === "start" ? "s" : this.rng.chance(0.5) ? "m" : "l";
    const room = new Room(this.rng.int(1, 1e9), this.themeFor(this.depth), kind, size);
    room.setDoors(kind === "boss" ? [] : this.choices(this.depth));
    return room;
  }

  /** Fill a fresh world with what its room holds and wire up how it ends. */
  populate(w: World) {
    const room = w.room, R = this.rng, kind = room.kind;
    const reward = this.current.reward;
    const p = w.player;
    w.phase = "fight";
    switch (kind) {
      case "start":
        w.banner = { title: "잿빛 첨탑", sub: "WASD 이동 · 마우스 조준 · 좌클릭 공격 · Space 대시 · Q 주문", t: -0.8 };
        w.phase = "cleared";
        w.after(0.3, () => w.openDoors());
        break;
      case "combat":
      case "elite": {
        const depth = this.depth;
        const nW = kind === "elite" ? 2 : 2 + (depth >= 4 ? 1 : 0) + (depth >= 7 ? 1 : 0);
        for (let i = 0; i < nW; i++) {
          const budget = 3 + depth * 0.95 + i * 1.2 + (kind === "elite" ? 1 : 0);
          const elites = kind === "elite" ? (i === nW - 1 ? 2 : 1) : depth >= 3 && R.chance(0.12 + depth * 0.02) ? 1 : 0;
          w.waves.push(() => this.spawnWave(w, budget, elites));
        }
        w.waveDelay = 0.8;
        w.onCleared = () => {
          const rk: RewardKind = kind === "elite" ? "rare" : (reward as RewardKind);
          w.after(0.8, () => w.props.push(new RewardOrb(w, room.cx, room.cy, rk === ("none" as any) ? "power" : rk)));
        };
        break;
      }
      case "treasure":
        w.phase = "cleared";
        w.props.push(new Chest(w, room.cx, room.cy - 6));
        break;
      case "fountain":
        w.phase = "cleared";
        w.props.push(new Fountain(w, room.cx, room.cy - 4));
        break;
      case "shop": {
        w.phase = "cleared";
        const items: [any, number][] = [
          ["skill", 70 + this.depth * 4],
          ["power", 60 + this.depth * 4],
          ["heart", 35],
          [R.chance(0.5) ? "maxhp" : "power", 55 + this.depth * 3],
        ];
        items.forEach(([k, price], i) => w.props.push(new ShopItem(w, room.cx + (i - 1.5) * 44, room.cy, k, price)));
        w.banner = { title: "떠돌이 상인의 자리", sub: "[G] 키로 구매", t: 0 };
        w.after(0.4, () => w.openDoors());
        break;
      }
      case "boss": {
        w.phase = "intro";
        w.after(1.4, () => {
          const b = new Boss(w, room.cx, room.cy - 20);
          w.enemies.push(b);
          w.bossBar = { name: "잿불 심장", a: b };
          w.phase = "fight";
        });
        w.onCleared = () => {
          this.won = true;
        };
        break;
      }
    }
    void p;
  }

  spawnWave(w: World, budget: number, elites: number) {
    const R = this.rng, depth = this.depth;
    const pool = Object.values(ENEMIES).filter((d) => d.minDepth <= depth);
    const picks: { key: string; elite: boolean }[] = [];
    let left = budget;
    for (let i = 0; i < elites; i++) {
      const d = R.pick(pool.filter((d) => d.cost >= 2 || depth < 3));
      picks.push({ key: d.key, elite: true });
      left -= d.cost * 2.5;
    }
    let guard = 0;
    while (left > 0.5 && guard++ < 40) {
      const opts = pool.filter((d) => d.cost <= left + 0.5);
      if (!opts.length) break;
      // newer monsters show up more where they first appear
      const d = R.weighted(opts.map((o) => [o, o.minDepth === depth ? 1.6 : 1] as const));
      picks.push({ key: d.key, elite: false });
      left -= d.cost;
    }
    picks.forEach((pk, i) => {
      const [x, y] = w.room.freeSpot(R, w.player.x, w.player.y, 90);
      w.after(i * 0.12, () => {
        const e = w.addEnemy(pk.key, x, y, pk.elite);
        if (pk.elite) w.spawnFx("spawn/spawn-portal", { x, y, width: 18 }, { speed: 2.4 });
        void e;
      });
    });
  }

  /** The door the hero walked through becomes the next room. */
  advance(d: Door) {
    this.depth++;
    this.current = { kind: d.kind, reward: d.reward };
  }
}
