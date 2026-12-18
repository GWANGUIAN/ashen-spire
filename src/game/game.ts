// Scenes and screens: the title, choosing a starting spell, unlocks, play with its HUD, the card choice after a
// room, pause and settings, and the end of a climb. Room changes go through pixelfx's screen transitions.

import { createFrame, clearFrame, painterFor } from "pixelfx";
import { Renderer } from "../engine/renderer";
import { Input } from "../engine/input";
import { audio } from "../engine/audio";
import { load, store, type SaveData } from "../engine/save";
import { FxInst, fxMod } from "../engine/fxlib";
import { W, H, hexc, mixc, clamp, fxRand } from "../engine/util";
import { drawText, wrap, textWidth } from "../engine/text";
import { World } from "./world";
import { Run, BOSS_DEPTH } from "./run";
import { Room, THEMES, type Door } from "./room";
import { SKILLS, SKILL_IDS, skillCdLabel } from "./skills";
import { offerCards, SKILL_PREVIEW, type Card } from "./upgrades";
import { drawPose, idlePose, SKINS } from "./rig";
import { UI, panel, bar, elementIcon, cursor, RARITY_COLOR, RARITY_NAME } from "../ui/draw";
import { ELEMENT_NAME, type Element } from "./types";
import { REWARD_COLOR } from "./world";

type Scene = "title" | "starter" | "unlocks" | "play" | "over" | "victory";
type Overlay = "none" | "cards" | "pause" | "settings";

const KEYS = ["Q", "E", "R", "F"];

interface Showcase {
  title: string;
  desc: string;
  rarity: "common" | "rare" | "epic";
  el?: Element;
  preview?: string;
  previewOpts?: any;
  tag?: string;
}

/** A live pixelfx preview inside a card's window. */
class Preview {
  fx: FxInst | null = null;
  id: string;
  opts: any;
  S = createFrame(112, 64);
  actor = false;
  rest = 0;
  constructor(id: string | undefined, opts: any = {}) {
    this.id = id ?? "";
    this.opts = opts;
    this.make();
  }
  make() {
    if (!this.id) return;
    const mod = fxMod(this.id);
    this.actor = !!mod.meta.actor;
    const [w, h] = mod.meta.size, [ox, oy] = mod.meta.origin;
    // fit the anchor so the effect's canvas sits in the window as well as it can
    let x = 56, y = 56;
    if (w < 112) x = ox + (112 - w) / 2;
    if (this.actor) x = 30;
    if (h < 64) y = oy + (64 - h) / 2;
    if (this.id.startsWith("fire/fireball") || this.id.startsWith("ice/ice-lance")) (x = 80), (y = 34);
    this.fx = new FxInst(mod, { x, y, seed: 3, ...this.opts }, 1);
  }
  update(dt: number) {
    if (!this.fx) return;
    if (this.rest > 0) {
      this.rest -= dt;
      if (this.rest <= 0) this.make();
      return;
    }
    this.fx.update(dt);
    if (this.fx.dead) this.rest = 0.3;
  }
  draw(dst: any, x: number, y: number, t: number) {
    const S = this.S;
    clearFrame(S);
    S.ox = 0;
    S.oy = 0;
    if (this.fx && this.rest <= 0) {
      this.fx.fx.draw(S, "back");
      if (this.actor) drawPose(S, idlePose(t), this.fx.o.x, this.fx.o.y, false, SKINS.hero);
      this.fx.fx.draw(S, "front");
    }
    const C = dst.color, L = dst.light;
    for (let j = 0; j < 64; j++)
      for (let i = 0; i < 112; i++) {
        const X = x + i, Y = y + j;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const c = S.color[j * 112 + i], l = S.light[j * 112 + i];
        const k = Y * W + X;
        if (c) C[k] = (c >>> 24) === 255 ? c : mixc(C[k] || UI.ink, c | 0xff000000, (c >>> 24) / 255);
        if (l & 0xffffff) {
          // light inside a card adds to its own pixels (the HUD is unlit)
          const d = C[k] || UI.ink;
          const r = Math.min(255, (d & 255) + (l & 255)), g = Math.min(255, ((d >>> 8) & 255) + ((l >>> 8) & 255)), b = Math.min(255, ((d >>> 16) & 255) + ((l >>> 16) & 255));
          C[k] = ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0;
        }
        void L;
      }
  }
}

export class Game {
  r: Renderer;
  input: Input;
  save: SaveData;
  scene: Scene = "title";
  overlay: Overlay = "none";
  run: Run | null = null;
  world: World | null = null;
  titleWorld: World | null = null;
  t = 0;
  sel = 0;
  trans: { fx: FxInst; swapAt: number; swapped: boolean; onSwap: () => void } | null = null;
  transFrame = createFrame(320, 180);
  cards: Card[] = [];
  cardPreviews: Preview[] = [];
  cardT = 0;
  cardKind: "skill" | "power" | "rare" = "power";
  starterPreview: Preview | null = null;
  hpChip = 1;
  overT = 0;
  earned = 0;
  pauseSel = 0;
  setSel = 0;
  settingsFrom: Overlay = "none";
  unlockPreview: Preview | null = null;
  debug = false;

  constructor(canvas: HTMLCanvasElement) {
    this.r = new Renderer(canvas);
    this.input = new Input(canvas);
    this.save = load();
    audio.sfxVol = this.save.settings.sfx;
    audio.setMusicVol(this.save.settings.music);
    this.makeTitleWorld();
  }

  // ---- worlds

  private makeTitleWorld() {
    const run = new Run(fxRand.int(1, 1e9), "fireball");
    const room = new Room(7, THEMES.ash, "start", "s");
    room.setDoors([{ kind: "combat", reward: "skill" }]);
    const w = new World(this.r, run, room, this.save.settings);
    w.demo = true;
    run.player.enter(w, room.cx, room.cy + 10);
    run.player.input = this.input;
    w.snapCamera();
    w.camX = (room.w - W) / 2;
    w.camY = Math.max(-8, room.cy - H / 2 - 20);
    for (let i = 0; i < 300; i++) w.update(1 / 60);
    this.titleWorld = w;
  }

  private startRun(starter: string) {
    const seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
    const run = new Run(seed, starter);
    const m = this.save.meta;
    // meta upgrades
    const hpUps = m.unlocked.filter((u) => u === "hp").length;
    run.player.maxHp += hpUps * 10;
    run.player.hp = run.player.maxHp;
    run.gold += m.unlocked.filter((u) => u === "gold").length * 30;
    this.run = run;
    this.save.meta.runs++;
    store(this.save);
    run.player.input = this.input;
    this.enterRoom("iris");
  }

  private enterRoom(transition: "iris" | "diamond-wipe" | "none" = "diamond-wipe") {
    const go = () => {
      const run = this.run!;
      const room = run.makeRoom(run.current.kind);
      const w = new World(this.r, run, room, this.save.settings);
      w.music = (n) => audio.music.play(n);
      w.debug = this.debug;
      run.player.enter(w, room.cx, room.y1 - 34);
      w.snapCamera();
      run.populate(w);
      w.onLeave = (d) => this.leave(d);
      w.onCards = (k) => this.openCards(k);
      w.spawnFx("arcane/blink-in", { x: run.player.x, y: run.player.y }, { speed: 1.8 });
      this.world = w;
      this.scene = "play";
      this.overlay = "none";
      audio.music.play(room.kind === "boss" ? "boss" : "spire");
      if (room.kind !== "start" && room.kind !== "boss") {
        const label: Record<string, string> = { combat: "전투", elite: "정예", treasure: "보물", fountain: "샘", shop: "상점" };
        w.banner = { title: `${run.depth}층 · ${room.theme.name}`, sub: label[room.kind] ?? "", t: 0.4 };
      }
      if (room.kind === "boss") w.banner = { title: "첨탑의 정수리", sub: "잿불 심장이 깨어난다", t: 0 };
    };
    if (transition === "none") return go();
    this.transition(transition, go);
  }

  private leave(d: Door) {
    this.run!.advance(d);
    this.enterRoom(d.kind === "boss" ? "iris" : "diamond-wipe");
  }

  private transition(id: string, onSwap: () => void) {
    const pal = this.run ? this.run.themeFor(this.run.depth + 1).torch ?? ["#1f0b10", "#4a1118", "#8c1d1c", "#cc3a1a", "#f2701f", "#ffae35", "#ffe27a", "#fff8d6"] : undefined;
    const speed = id === "iris" ? 1.7 : 2.2;
    const fx = new FxInst("transitions/" + id, { x: 0, y: 0, ...(pal && id === "diamond-wipe" ? { palette: pal } : {}) }, speed, "ui");
    const swapAt = id === "iris" ? 1.12 : id === "burn-away" ? 1.5 : 0.86;
    this.trans = { fx, swapAt, swapped: false, onSwap };
  }

  // ---- cards

  openCards(kind: "skill" | "power" | "rare") {
    const run = this.run!;
    this.cards = offerCards(run.player, kind, run.rng, this.save.meta.unlocked);
    if (!this.cards.length) {
      this.world?.openDoors();
      return;
    }
    this.cardKind = kind;
    this.cardPreviews = this.cards.map((c) => new Preview(c.preview, c.previewOpts));
    this.overlay = "cards";
    this.cardT = 0;
    this.sel = 1;
    audio.play("card");
  }
  private pickCard(i: number) {
    const c = this.cards[i];
    if (!c) return;
    c.apply(this.run!.player);
    audio.play("confirm", { pitch: 1.2 });
    audio.play("levelup");
    const w = this.world!;
    const p = w.player;
    w.spawnFx("ui/level-up", { x: p.x, y: p.y, text: c.kind === "skill" ? "NEW SPELL!" : c.kind === "rank" ? "RANK UP!" : "POWER UP!" }, { speed: 1.3 }).follow = p;
    this.overlay = "none";
    this.cards = [];
    w.after(0.6, () => w.openDoors());
  }

  // ---- the loop

  update(dt: number) {
    this.t += dt;
    const inp = this.input;
    inp.poll();
    if (inp.anyKey) audio.unlock();
    if (inp.pressed("debug")) {
      this.debug = !this.debug;
      if (this.world) this.world.debug = this.debug;
    }
    if (this.trans) {
      const tr = this.trans;
      tr.fx.update(dt);
      if (!tr.swapped && tr.fx.t >= tr.swapAt) {
        tr.swapped = true;
        tr.onSwap();
      }
      if (tr.fx.dead) this.trans = null;
    }
    switch (this.scene) {
      case "title":
        this.updateTitle(dt);
        break;
      case "starter":
        this.updateStarter(dt);
        break;
      case "unlocks":
        this.updateUnlocks(dt);
        break;
      case "play":
        this.updatePlay(dt);
        break;
      case "over":
      case "victory":
        this.titleWorld?.update(dt);
        this.overT += dt;
        if (this.overT > 1.2 && (inp.pressed("confirm") || inp.pressed("attack") || inp.pressed("back"))) {
          audio.play("confirm");
          this.transition("diamond-wipe", () => {
            this.scene = "title";
            this.sel = 0;
            this.run = null;
            this.world = null;
            audio.music.play("title");
          });
        }
        break;
    }
  }

  private menuNav(n: number, sel: number, mouseItems?: { x: number; y: number; w: number; h: number }[]) {
    const inp = this.input;
    if (inp.pressed("up") || inp.pressed("left")) (sel = (sel + n - 1) % n), audio.play("uiMove");
    if (inp.pressed("down") || inp.pressed("right")) (sel = (sel + 1) % n), audio.play("uiMove");
    if (mouseItems && !inp.usingPad) {
      mouseItems.forEach((b, i) => {
        if (inp.mouseX >= b.x && inp.mouseX < b.x + b.w && inp.mouseY >= b.y && inp.mouseY < b.y + b.h && sel !== i) {
          if (this.lastHover !== i) audio.play("uiMove");
          sel = i;
          this.lastHover = i;
        }
      });
    }
    return sel;
  }
  private lastHover = -1;
  private confirmed() {
    const i = this.input;
    return i.pressed("confirm") || i.pressed("attack") || i.pressed("interact");
  }

  private titleItems = ["등반 시작", "주문 해금", "설정"];
  private titleBoxes() {
    return this.titleItems.map((_, i) => ({ x: W / 2 - 50, y: 168 + i * 22, w: 100, h: 18 }));
  }
  private updateTitle(dt: number) {
    const w = this.titleWorld!;
    w.update(dt);
    w.player.animT += dt;
    audio.music.play("title");
    if (this.overlay === "settings") return this.updateSettings();
    if (this.trans) return;
    this.sel = this.menuNav(this.titleItems.length, this.sel, this.titleBoxes());
    if (this.confirmed()) {
      audio.play("confirm");
      if (this.sel === 0) {
        this.scene = "starter";
        this.sel = 0;
        this.starterPreview = null;
      } else if (this.sel === 1) {
        this.scene = "unlocks";
        this.sel = 0;
        this.unlockPreview = null;
      } else {
        this.settingsFrom = "none";
        this.overlay = "settings";
        this.setSel = 0;
      }
    }
  }

  private starters() {
    return SKILL_IDS.filter((id) => SKILLS[id].starter || this.save.meta.unlocked.includes(id));
  }
  private updateStarter(dt: number) {
    this.titleWorld!.update(dt);
    const list = this.starters();
    const inp = this.input;
    const prev = this.sel;
    if (inp.pressed("left") || inp.pressed("up")) (this.sel = (this.sel + list.length - 1) % list.length), audio.play("uiMove");
    if (inp.pressed("right") || inp.pressed("down")) (this.sel = (this.sel + 1) % list.length), audio.play("uiMove");
    // mouse: arrows at the sides
    if (inp.pressed("attack") && !inp.usingPad) {
      if (inp.mouseX < W / 2 - 80) (this.sel = (this.sel + list.length - 1) % list.length), audio.play("uiMove"), inp.consume("attack"), inp.consume("confirm");
      else if (inp.mouseX > W / 2 + 80) (this.sel = (this.sel + 1) % list.length), audio.play("uiMove"), inp.consume("attack"), inp.consume("confirm");
    }
    if (!this.starterPreview || prev !== this.sel) this.starterPreview = new Preview(SKILL_PREVIEW[list[this.sel]]);
    this.starterPreview.update(dt);
    if (inp.pressed("back")) {
      this.scene = "title";
      this.sel = 0;
      return;
    }
    if (!this.trans && (inp.pressed("confirm") || inp.pressed("attack"))) {
      audio.play("confirm", { pitch: 0.8 });
      this.startRun(list[this.sel]);
    }
  }

  private unlockList() {
    const spells = SKILL_IDS.filter((id) => !SKILLS[id].starter).map((id) => ({ id, name: SKILLS[id].name, cost: SKILLS[id].unlockCost ?? 40, el: SKILLS[id].el as Element, kind: "spell" as const }));
    const metaUps = [
      { id: "hp", name: "단련된 몸 (+10 생명)", cost: 25, el: "holy" as Element, kind: "meta" as const },
      { id: "gold", name: "여비 (+30 황금)", cost: 20, el: "earth" as Element, kind: "meta" as const },
    ];
    return [...spells, ...metaUps];
  }
  private updateUnlocks(dt: number) {
    this.titleWorld!.update(dt);
    const list = this.unlockList();
    const inp = this.input;
    const boxes = list.map((_, i) => ({ x: 24 + (i % 2) * 150, y: 46 + Math.floor(i / 2) * 19, w: 146, h: 17 }));
    const prev = this.sel;
    this.sel = this.menuNav(list.length, this.sel, boxes);
    const it = list[this.sel];
    if (!this.unlockPreview || prev !== this.sel) this.unlockPreview = it.kind === "spell" ? new Preview(SKILL_PREVIEW[it.id]) : new Preview(it.id === "hp" ? "holy/heal" : "pickups/coin-spin");
    this.unlockPreview.update(dt);
    if (inp.pressed("back")) {
      this.scene = "title";
      this.sel = 1;
      return;
    }
    if (this.confirmed()) {
      const m = this.save.meta;
      const owned = it.kind === "spell" ? m.unlocked.includes(it.id) : m.unlocked.filter((u) => u === it.id).length >= 3;
      const cost = it.kind === "meta" ? it.cost * (1 + m.unlocked.filter((u) => u === it.id).length) : it.cost;
      if (owned || m.shards < cost) {
        audio.play("uiMove", { pitch: 0.5 });
        return;
      }
      m.shards -= cost;
      m.unlocked.push(it.id);
      store(this.save);
      audio.play("levelup");
    }
  }

  private updatePlay(dt: number) {
    const w = this.world!;
    const inp = this.input;
    if (this.overlay === "cards") {
      this.cardT += dt;
      for (const p of this.cardPreviews) p.update(dt);
      const boxes = this.cards.map((_, i) => this.cardBox(i));
      this.sel = this.menuNav(this.cards.length, this.sel, boxes);
      if (this.cardT > 0.5) {
        if (inp.pressed("n1")) this.pickCard(0);
        else if (inp.pressed("n2")) this.pickCard(1);
        else if (inp.pressed("n3")) this.pickCard(2);
        else if (inp.pressed("confirm") || inp.pressed("dash")) this.pickCard(this.sel);
        else if (inp.pressed("attack")) {
          const b = boxes[this.sel];
          if (!inp.usingPad && inp.mouseX >= b.x && inp.mouseX < b.x + b.w && inp.mouseY >= b.y && inp.mouseY < b.y + b.h) this.pickCard(this.sel);
        }
      }
      // the world holds still behind the cards, its fire still burning
      for (const f of w.fx) if (f.follow === null) f.update(0);
      return;
    }
    if (this.overlay === "pause") return this.updatePause();
    if (this.overlay === "settings") return this.updateSettings();
    if (inp.pressed("pause") && !this.trans) {
      this.overlay = "pause";
      this.pauseSel = 0;
      audio.play("ui");
      return;
    }
    if (this.trans && !this.trans.swapped) {
      // walking out through the door
      w.update(dt * 0.5);
      return;
    }
    w.update(dt);
    this.run!.time += dt;
    const p = w.player;
    // hp chip
    const f = p.hp / p.maxHp;
    this.hpChip = this.hpChip > f ? Math.max(f, this.hpChip - dt * 0.35) : f;
    if (p.dead && p.stateT > 2.2 && !this.trans) this.endRun(false);
    if (this.run!.won && !this.trans && this.scene === "play") {
      this.run!.won = false;
      w.after(2.5, () => this.endRun(true));
    }
  }

  private pauseItems = ["계속하기", "설정", "포기하고 돌아가기"];
  private updatePause() {
    const inp = this.input;
    const boxes = this.pauseItems.map((_, i) => ({ x: W / 2 - 60, y: 110 + i * 22, w: 120, h: 18 }));
    this.pauseSel = this.menuNav(this.pauseItems.length, this.pauseSel, boxes);
    if (inp.pressed("pause") || inp.pressed("back")) {
      this.overlay = "none";
      return;
    }
    if (this.confirmed()) {
      audio.play("confirm");
      if (this.pauseSel === 0) this.overlay = "none";
      else if (this.pauseSel === 1) {
        this.settingsFrom = "pause";
        this.overlay = "settings";
        this.setSel = 0;
      } else {
        this.overlay = "none";
        this.endRun(false);
      }
      inp.consume("attack");
    }
  }

  private settingRows() {
    const s = this.save.settings;
    return [
      { label: "효과음", value: `${Math.round(s.sfx * 100)}%`, adj: (d: number) => ((s.sfx = clamp(Math.round((s.sfx + d * 0.1) * 10) / 10)), (audio.sfxVol = s.sfx), audio.play("hit")) },
      { label: "음악", value: `${Math.round(s.music * 100)}%`, adj: (d: number) => ((s.music = clamp(Math.round((s.music + d * 0.1) * 10) / 10)), audio.setMusicVol(s.music)) },
      { label: "화면 흔들림", value: `${Math.round(s.shake * 100)}%`, adj: (d: number) => (s.shake = clamp(Math.round((s.shake + d * 0.25) * 4) / 4)) },
      { label: "번쩍임 효과", value: s.flashes ? "켜기" : "줄이기", adj: () => (s.flashes = !s.flashes) },
      { label: "피해 숫자", value: s.damageNumbers ? "표시" : "숨김", adj: () => (s.damageNumbers = !s.damageNumbers) },
      { label: "돌아가기", value: "", adj: () => {} },
    ];
  }
  private updateSettings() {
    const inp = this.input;
    const rows = this.settingRows();
    const boxes = rows.map((_, i) => ({ x: W / 2 - 100, y: 70 + i * 20, w: 200, h: 17 }));
    const prev = this.setSel;
    if (inp.pressed("up")) (this.setSel = (this.setSel + rows.length - 1) % rows.length), audio.play("uiMove");
    if (inp.pressed("down")) (this.setSel = (this.setSel + 1) % rows.length), audio.play("uiMove");
    if (!inp.usingPad)
      boxes.forEach((b, i) => {
        if (inp.mouseX >= b.x && inp.mouseX < b.x + b.w && inp.mouseY >= b.y && inp.mouseY < b.y + b.h) this.setSel = i;
      });
    void prev;
    const row = rows[this.setSel];
    const back = () => {
      store(this.save);
      this.overlay = this.settingsFrom;
      audio.play("ui");
    };
    if (inp.pressed("back")) return back();
    if (inp.pressed("left")) row.adj(-1), audio.play("uiMove");
    if (inp.pressed("right")) row.adj(1), audio.play("uiMove");
    if (this.confirmed()) {
      inp.consume("attack");
      if (this.setSel === rows.length - 1) return back();
      row.adj(1);
      audio.play("uiMove");
    }
  }

  private endRun(won: boolean) {
    const run = this.run!;
    const m = this.save.meta;
    // shards: what was picked up, plus a share for depth reached, more for a win
    this.earned = run.shards + Math.floor(run.depth * 1.5) + (won ? 25 : 0);
    m.shards += this.earned;
    m.bestDepth = Math.max(m.bestDepth, run.depth);
    if (won) {
      m.wins++;
      m.bestTime = m.bestTime ? Math.min(m.bestTime, run.time) : run.time;
    }
    store(this.save);
    this.transition(won ? "iris" : "burn-away", () => {
      this.scene = won ? "victory" : "over";
      this.overT = 0;
      this.world = null;
      audio.music.play(won ? "victory" : "title");
    });
  }

  // ---- drawing

  draw() {
    const r = this.r;
    const showWorld = this.scene === "play" ? this.world : this.titleWorld;
    if (showWorld) showWorld.draw();
    else r.begin(0, 0);
    const hud = r.hud;
    switch (this.scene) {
      case "title":
        this.drawTitle(hud);
        break;
      case "starter":
        this.drawStarter(hud);
        break;
      case "unlocks":
        this.drawUnlocks(hud);
        break;
      case "play":
        this.drawHud(hud);
        if (this.overlay === "cards") this.drawCards(hud);
        if (this.overlay === "pause") this.drawPause(hud);
        break;
      case "over":
      case "victory":
        this.drawEnd(hud);
        break;
    }
    if (this.overlay === "settings") this.drawSettings(hud);
    if (this.trans) this.drawTransition(hud);
    // the cursor: crosshair in play, a pointer elsewhere
    const inp = this.input;
    if (!inp.usingPad) cursor(hud, inp.mouseX, inp.mouseY, this.t, this.scene === "play" && this.overlay === "none");
    r.present();
  }

  private dim(f: any, k = 0.6) {
    const C = f.color, n = W * H, c = (Math.round(k * 255) << 24) | 0x0a0610;
    for (let i = 0; i < n; i++) if (!C[i]) C[i] = c >>> 0;
  }

  private drawTitle(f: any) {
    const t = this.t;
    // the title: big, gradient, its glow pulsing
    const grad = [hexc("#fff4d6"), hexc("#ffd08a"), hexc("#ff9a4a"), hexc("#c8462a")];
    const P = painterFor(f);
    const bob = Math.round(Math.sin(t * 1.3) * 1);
    drawText(f, "ASHEN SPIRE", W / 2, 34 + bob, 0, { font: "b", scale: 3, align: "center", outline: UI.ink, grad });
    P.glow(W / 2, 54, 120, hexc("#ff7a3a"), 0.18 + 0.05 * Math.sin(t * 2));
    drawText(f, "잿 빛  첨 탑", W / 2, 80 + bob, hexc("#e8d8c8"), { font: "b", scale: 2, align: "center", outline: UI.ink });
    drawText(f, "봉인이 깨진 첨탑을 올라 잿불 심장을 꺼뜨려라", W / 2, 112, UI.dim, { font: "s", align: "center", outline: UI.ink });
    this.drawMenu(f, this.titleItems, this.sel, 168);
    const m = this.save.meta;
    drawText(f, `영혼 파편 ${m.shards}   ·   최고 도달 ${m.bestDepth}층   ·   승리 ${m.wins}회`, W / 2, H - 16, UI.dim, { font: "xs", align: "center", outline: UI.ink });
    drawText(f, "made with pixelfx", W - 6, H - 10, hexc("#5a4e68"), { font: "xs", align: "right" });
  }

  private drawMenu(f: any, items: string[], sel: number, y0: number) {
    items.forEach((s, i) => {
      const y = y0 + i * 22, on = i === sel;
      if (on) {
        panel(f, W / 2 - 54, y - 3, 108, 19, { fill: hexc("#3a2030"), edge: UI.ember });
        const P = painterFor(f);
        const k = Math.floor(this.t * 6) % 2;
        P.tri(W / 2 - 64 + k, y + 3, W / 2 - 64 + k, y + 11, W / 2 - 60 + k, y + 7, UI.ember);
        P.tri(W / 2 + 64 - k, y + 3, W / 2 + 64 - k, y + 11, W / 2 + 60 - k, y + 7, UI.ember);
      }
      drawText(f, s, W / 2, y, on ? hexc("#fff0d8") : UI.dim, { font: on ? "b" : "m", align: "center", outline: UI.ink });
    });
  }

  private drawCard(f: any, c: Showcase, x: number, y: number, w: number, h: number, on: boolean, prev: Preview | null, appear = 1) {
    const rc = RARITY_COLOR[c.rarity];
    const lift = on ? -4 : 0;
    y += lift + Math.round((1 - appear) * 30);
    panel(f, x, y, w, h, { fill: on ? hexc("#2a1f34") : UI.panel, edge: on ? rc : mixc(rc, UI.ink, 0.45) });
    // the preview window
    const P = painterFor(f);
    const wx = x + Math.round((w - 112) / 2), wy = y + 6;
    P.rect(wx - 1, wy - 1, 114, 66, UI.ink);
    for (let j = 0; j < 64; j++) P.rect(wx, wy + j, 112, 1, mixc(hexc("#120c18"), hexc("#2a2030"), j / 64));
    prev?.draw(f, wx, wy, this.t);
    // title, tags, text
    let ty = wy + 70;
    if (c.el) elementIcon(f, c.el, x + 7, ty + 1);
    drawText(f, c.title, x + (c.el ? 21 : 8), ty, hexc("#fff0d8"), { font: "b", outline: UI.ink });
    ty += 15;
    const tag = c.tag ?? (c.el ? `${RARITY_NAME[c.rarity]} · ${ELEMENT_NAME[c.el]}` : RARITY_NAME[c.rarity]);
    drawText(f, tag, x + 8, ty, rc, { font: "xs" });
    ty += 11;
    for (const line of wrap(c.desc, w - 16, "s")) {
      drawText(f, line, x + 8, ty, hexc("#d8ccc0"), { font: "s" });
      ty += 11;
    }
  }

  private cardBox(i: number) {
    const cw = 128, gap = 14, total = cw * 3 + gap * 2, x0 = (W - total) / 2;
    return { x: x0 + i * (cw + gap), y: 58, w: cw, h: 178 };
  }

  private drawCards(f: any) {
    this.dim(f, 0.55);
    const head = this.cardKind === "skill" ? "새로운 주문을 익힌다" : this.cardKind === "rare" ? "정예의 전리품" : "힘을 하나 고른다";
    const a = clamp(this.cardT * 3);
    drawText(f, head, W / 2, 26, hexc("#ffe0b0"), { font: "b", scale: 1, align: "center", outline: UI.ink, alpha: a });
    drawText(f, "클릭 · 1 2 3 · ←→ + Enter", W / 2, 42, UI.dim, { font: "xs", align: "center", alpha: a });
    this.cards.forEach((c, i) => {
      const b = this.cardBox(i);
      const appear = clamp((this.cardT - i * 0.08) * 4);
      this.drawCard(f, { title: c.title, desc: c.desc, rarity: c.rarity, el: c.el, tag: c.kind === "skill" ? `새 주문 · ${ELEMENT_NAME[c.el!]}` : c.kind === "rank" ? `주문 강화 · ${ELEMENT_NAME[c.el!]}` : undefined }, b.x, b.y, b.w, b.h, i === this.sel, this.cardPreviews[i], appear);
      drawText(f, String(i + 1), b.x + b.w - 9, b.y + 6, UI.dim, { font: "xs" });
    });
  }

  private drawStarter(f: any) {
    this.dim(f, 0.45);
    const list = this.starters();
    const id = list[this.sel];
    const s = SKILLS[id];
    drawText(f, "첫 주문을 고른다", W / 2, 18, hexc("#ffe0b0"), { font: "b", align: "center", outline: UI.ink });
    drawText(f, `${this.sel + 1} / ${list.length}`, W / 2, 34, UI.dim, { font: "xs", align: "center" });
    const cw = 150, x = (W - cw) / 2;
    this.drawCard(f, { title: s.name, desc: s.desc(1) + `\n재사용 ${s.cd}초 · Q 키`, rarity: "rare", el: s.el }, x, 48, cw, 186, true, this.starterPreview);
    const P = painterFor(f);
    const k = Math.floor(this.t * 4) % 2;
    P.tri(x - 18 - k, 140, x - 10 - k, 132, x - 10 - k, 148, UI.ember);
    P.tri(x + cw + 18 + k, 140, x + cw + 10 + k, 132, x + cw + 10 + k, 148, UI.ember);
    drawText(f, "←→ 선택 · Enter/클릭 시작 · Esc 뒤로", W / 2, H - 22, UI.dim, { font: "xs", align: "center", outline: UI.ink });
  }

  private drawUnlocks(f: any) {
    this.dim(f, 0.35);
    const m = this.save.meta;
    drawText(f, "주문 해금", W / 2, 14, hexc("#ffe0b0"), { font: "b", align: "center", outline: UI.ink });
    drawText(f, `영혼 파편 ${m.shards}`, W / 2, 30, hexc("#c684ff"), { font: "s", align: "center", outline: UI.ink });
    const list = this.unlockList();
    list.forEach((it, i) => {
      const x = 24 + (i % 2) * 150, y = 46 + Math.floor(i / 2) * 19;
      const n = m.unlocked.filter((u) => u === it.id).length;
      const owned = it.kind === "spell" ? n > 0 : n >= 3;
      const cost = it.kind === "meta" ? it.cost * (1 + n) : it.cost;
      const on = i === this.sel;
      panel(f, x, y, 146, 17, { fill: on ? hexc("#2e2038") : UI.panel, edge: on ? UI.ember : UI.edge });
      elementIcon(f, it.el, x + 4, y + 3, owned ? 1 : 0.6);
      drawText(f, it.name + (it.kind === "meta" && n ? ` ${n}/3` : ""), x + 18, y + 2, owned ? hexc("#9ad89a") : on ? hexc("#fff0d8") : UI.dim, { font: "s" });
      drawText(f, owned ? "완료" : `${cost}`, x + 140, y + 3, owned ? hexc("#6ab06a") : m.shards >= cost ? hexc("#c684ff") : hexc("#6a5a7a"), { font: "xs", align: "right" });
    });
    // a preview panel on the right
    const it = list[this.sel];
    const px = 330, py = 46;
    panel(f, px - 6, py - 6, 136, 170);
    this.unlockPreview?.draw(f, px + 6 - 6, py, this.t);
    const desc = it.kind === "spell" ? SKILLS[it.id].desc(1) : it.id === "hp" ? "매 등반을 생명력 +10 상태로 시작한다. (최대 3회)" : "매 등반을 황금 +30 을 가지고 시작한다. (최대 3회)";
    let y = py + 70;
    drawText(f, it.kind === "spell" ? SKILLS[it.id].name : it.name, px, y, hexc("#fff0d8"), { font: "b" });
    y += 15;
    for (const line of wrap(desc + (it.kind === "spell" ? "\n해금하면 첫 주문으로 고를 수 있다." : ""), 118, "s")) {
      drawText(f, line, px, y, hexc("#d8ccc0"), { font: "s" });
      y += 11;
    }
    drawText(f, "Enter/클릭 해금 · Esc 뒤로", W / 2, H - 14, UI.dim, { font: "xs", align: "center", outline: UI.ink });
  }

  private drawPause(f: any) {
    this.dim(f, 0.6);
    drawText(f, "일시정지", W / 2, 70, hexc("#ffe0b0"), { font: "b", scale: 2, align: "center", outline: UI.ink });
    this.drawMenu(f, this.pauseItems, this.pauseSel, 114);
    this.drawBuild(f, 16, 196);
  }

  /** The hero's build: spells and powers. */
  private drawBuild(f: any, x: number, y: number) {
    const p = this.run?.player;
    if (!p) return;
    const powers = [...p.perks.entries()].filter(([k]) => k.startsWith("card:"));
    drawText(f, `강화 ${powers.length}개 · 처치 ${this.run!.kills} · ${fmtTime(this.run!.time)}`, x, y, UI.dim, { font: "xs" });
  }

  private drawSettings(f: any) {
    this.dim(f, 0.7);
    panel(f, W / 2 - 112, 40, 224, 190);
    drawText(f, "설정", W / 2, 48, hexc("#ffe0b0"), { font: "b", align: "center", outline: UI.ink });
    this.settingRows().forEach((row, i) => {
      const y = 70 + i * 20, on = i === this.setSel;
      if (on) panel(f, W / 2 - 100, y - 2, 200, 17, { fill: hexc("#3a2030"), edge: UI.ember });
      drawText(f, row.label, W / 2 - 90, y, on ? hexc("#fff0d8") : UI.dim, { font: "m" });
      if (row.value) drawText(f, `◀ ${row.value} ▶`, W / 2 + 90, y, on ? UI.gold : UI.dim, { font: "m", align: "right" });
    });
    drawText(f, "↑↓ 선택 · ←→ 조절 · Esc 닫기", W / 2, 214, UI.dim, { font: "xs", align: "center" });
  }

  private drawEnd(f: any) {
    this.dim(f, 0.55);
    const won = this.scene === "victory";
    const grad = won ? [hexc("#fffbe6"), hexc("#ffe066"), hexc("#f0b424")] : [hexc("#ffb0a0"), hexc("#ff5a50"), hexc("#8c1424")];
    drawText(f, won ? "잿불이 꺼졌다" : "재로 돌아가다", W / 2, 50, 0, { font: "b", scale: 2, align: "center", outline: UI.ink, grad });
    drawText(f, won ? "첨탑의 심장이 멈추고, 새벽이 든다." : "첨탑은 또 하나의 영혼을 삼켰다.", W / 2, 82, UI.dim, { font: "s", align: "center", outline: UI.ink });
    const run = this.run;
    if (run) {
      const rows: [string, string][] = [
        ["도달", `${Math.min(run.depth, BOSS_DEPTH)}층`],
        ["시간", fmtTime(run.time)],
        ["처치", `${run.kills}`],
        ["황금", `${run.gold}`],
        ["획득한 영혼 파편", `+${this.earned}`],
      ];
      panel(f, W / 2 - 90, 104, 180, rows.length * 16 + 14);
      rows.forEach(([k, v], i) => {
        drawText(f, k, W / 2 - 78, 112 + i * 16, UI.dim, { font: "m" });
        drawText(f, v, W / 2 + 78, 112 + i * 16, i === rows.length - 1 ? hexc("#c684ff") : hexc("#fff0d8"), { font: "m", align: "right" });
      });
      // the spells taken up
      const taken = run.player.skills.filter((s) => s);
      taken.forEach((s, i) => elementIcon(f, SKILLS[s!.id].el, Math.round(W / 2 - (taken.length * 20 - 9) / 2 + i * 20), 200, 1));
    }
    if (this.overT > 1.2 && Math.floor(this.t * 2) % 2 === 0) drawText(f, "아무 키나 눌러 계속", W / 2, H - 26, UI.text, { font: "s", align: "center", outline: UI.ink });
  }

  private drawHud(f: any) {
    const w = this.world!, run = this.run!, p = w.player;
    // health
    panel(f, 6, 6, 128, 22);
    const frac = clamp(p.hp / p.maxHp);
    bar(f, 26, 11, 102, 6, frac, this.hpChip, UI.hp);
    const P = painterFor(f);
    // a heart
    P.sprite([".aa.aa.", "abbabba", "abbbbba", ".abbba.", "..aba..", "...a..."], { a: "#4a0a14", b: "#ff4a5a" }, 12, 12);
    drawText(f, `${Math.ceil(p.hp)}/${p.maxHp}`, 128, 17, UI.text, { font: "xs", align: "right", outline: UI.ink });
    // dash pips
    for (let i = 0; i < p.stats.dashCharges; i++) {
      const full = i < p.dashCharges;
      P.rect(28 + i * 9, 20, 7, 3, UI.ink);
      P.rect(29 + i * 9, 20, 5, 2, full ? hexc("#9be0ff") : hexc("#2a3a4a"));
    }
    // gold, shards, depth, time
    panel(f, W - 110, 6, 104, 22);
    P.sprite([".aaa.", "abbba", "abcba", "abbba", ".aaa."], { a: "#86520c", b: "#f0b424", c: "#fff6c4" }, W - 104, 11);
    drawText(f, `${run.gold}`, W - 96, 9, UI.gold, { font: "s", outline: UI.ink });
    P.sprite(["..a..", ".aba.", "abcba", ".aba.", "..a.."], { a: "#481c88", b: "#9a48ec", c: "#ecc8ff" }, W - 60, 11);
    drawText(f, `${run.shards}`, W - 52, 9, hexc("#c684ff"), { font: "s", outline: UI.ink });
    drawText(f, `${Math.min(run.depth, BOSS_DEPTH)}/${BOSS_DEPTH}층`, W - 10, 9, UI.text, { font: "s", align: "right", outline: UI.ink });
    drawText(f, fmtTime(run.time), W - 10, 19, UI.dim, { font: "xs", align: "right" });
    // spell slots
    const sx0 = W / 2 - (4 * 26) / 2;
    for (let i = 0; i < 4; i++) {
      const s = p.skills[i], x = sx0 + i * 26, y = H - 30;
      panel(f, x, y, 24, 24, { fill: s ? hexc("#22182a") : hexc("#140f18") });
      if (s) {
        const def = SKILLS[s.id];
        const cdf = p.skillCdFrac(i);
        elementIcon(f, def.el, x + 7, y + 6, cdf > 0 ? 0.45 : 1);
        if (cdf > 0) {
          const hh = Math.round(20 * cdf);
          P.rect(x + 2, y + 2 + (20 - hh), 20, hh, hexc("#000000"), 0.5);
          drawText(f, skillCdLabel(s.cd), x + 12, y + 13, UI.text, { font: "xs", align: "center", outline: UI.ink });
        } else if (s.cd === 0 && p.state !== "dead") {
          // ready: a thin glow
          P.glow(x + 12, y + 12, 14, hexc(elementGlow(def.el)), 0.12);
        }
        for (let l = 0; l < s.lvl; l++) P.rect(x + 3 + l * 4, y + 20, 3, 2, UI.gold);
      }
      drawText(f, KEYS[i], x + 12, y - 9, s ? UI.text : hexc("#4a4058"), { font: "xs", align: "center", outline: UI.ink });
    }
    // combo
    if (w.combo >= 4) {
      const k = clamp(w.comboT / 2.4);
      drawText(f, `${w.combo}`, W - 12, 40, mixc(UI.ember, hexc("#ffffff"), k * 0.5), { font: "b", scale: 2, align: "right", outline: UI.ink, alpha: 0.4 + k * 0.6 });
      drawText(f, "연속 처치", W - 12, 66, UI.ember, { font: "xs", align: "right", outline: UI.ink, alpha: 0.4 + k * 0.6 });
    }
    // enemies left
    if (w.phase === "fight" && w.room.kind !== "boss") {
      const n = w.aliveEnemies + (w.waves.length - w.waveIdx > 0 ? 0 : 0);
      drawText(f, `남은 적 ${n}  ·  파도 ${Math.min(w.waveIdx, w.waves.length)}/${w.waves.length}`, 10, 32, UI.dim, { font: "xs", outline: UI.ink });
    }
    // boss
    if (w.bossBar) {
      const b = w.bossBar.a;
      const bw = 260, x = (W - bw) / 2, y = H - 50;
      drawText(f, w.bossBar.name, W / 2, y - 12, hexc("#ecc8ff"), { font: "b", align: "center", outline: UI.ink });
      bar(f, x, y, bw, 5, clamp(b.hp / b.maxHp), clamp(b.hp / b.maxHp), [hexc("#ecc8ff"), hexc("#9a48ec"), hexc("#481c88")], hexc("#1a1024"));
      for (const m of [0.66, 0.33]) P.rect(x + Math.round(bw * m), y - 1, 1, 7, UI.ink);
    }
    // the room's banner
    if (w.banner && w.banner.t > 0) {
      const t = w.banner.t, a = t < 0.3 ? t / 0.3 : t > 2.6 ? Math.max(0, 1 - (t - 2.6) / 0.6) : 1;
      const slide = Math.round((1 - Math.min(1, t / 0.3)) * 10);
      drawText(f, w.banner.title, W / 2 + slide, 52, hexc("#fff0d8"), { font: "b", scale: 2, align: "center", outline: UI.ink, alpha: a });
      if (w.banner.sub) drawText(f, w.banner.sub, W / 2 - slide, 80, hexc("#d8c0a8"), { font: "s", align: "center", outline: UI.ink, alpha: a });
    }
    // which way the doors lead
    if (w.phase === "open") {
      for (const d of w.room.doors) {
        const sx = d.x - w.r.frame.ox, sy = d.y - w.r.frame.oy - 50;
        if (sx < -30 || sx > W + 30) continue;
        const label = DOOR_LABEL[d.kind] + (d.reward !== "none" && (d.kind === "combat") ? ` · ${REWARD_LABEL[d.reward]}` : "");
        drawText(f, label, sx, sy, hexc(REWARD_COLOR[d.reward] ?? "#ffffff"), { font: "s", align: "center", outline: UI.ink });
      }
    }
    if (p.dead) {
      const k = clamp(p.stateT / 1.5);
      drawText(f, "쓰러졌다…", W / 2, 110, hexc("#ff8a7a"), { font: "b", scale: 2, align: "center", outline: UI.ink, alpha: k });
    }
    if (this.debug) {
      drawText(f, `fx ${w.fx.length} · ui ${w.ufx.length} · enemies ${w.aliveEnemies} · proj ${w.projectiles.length} · parts ${w.particles.length} · ${this.fps.toFixed(0)} fps`, 6, H - 10, hexc("#00ff88"), { font: "xs", outline: UI.ink });
    }
  }
  fps = 60;

  private drawTransition(hud: any) {
    const T = this.transFrame;
    clearFrame(T);
    this.trans!.fx.fx.draw(T);
    // 320 x 180 to 480 x 270: every source pixel covers 1.5 screen pixels
    const C = hud.color, L = hud.light, SC = T.color, SL = T.light;
    for (let y = 0; y < H; y++) {
      const sy = Math.floor(y / 1.5) * 320;
      for (let x = 0; x < W; x++) {
        const si = sy + Math.floor(x / 1.5), c = SC[si], l = SL[si], i = y * W + x;
        if (c) C[i] = (c >>> 24) === 255 ? c : mixc(C[i] || 0xff000000, c | 0xff000000, (c >>> 24) / 255);
        if (l & 0xffffff) L[i] = l;
      }
    }
  }
}

const DOOR_LABEL: Record<string, string> = { combat: "전투", elite: "정예", treasure: "보물", fountain: "샘", shop: "상점", boss: "정수리", start: "" };
const REWARD_LABEL: Record<string, string> = { skill: "주문", power: "강화", gold: "황금", heal: "생명", none: "" };

function elementGlow(el: Element) {
  return { fire: "#ff8a2a", ice: "#58b4ec", bolt: "#7cc8ff", holy: "#ffd84a", shadow: "#9a48ec", poison: "#6cb82a", earth: "#b88a52", arcane: "#c684ff", phys: "#d0d8e6" }[el];
}

export function fmtTime(s: number) {
  const m = Math.floor(s / 60), r = Math.floor(s % 60);
  return `${m}:${r.toString().padStart(2, "0")}`;
}

void textWidth;
