// Keyboard, mouse and gamepad, polled once per tick. Actions are named, so menus and play read the same thing.

import { W, H } from "./util";

export type Action = "n1" | "n2" | "n3" | "attack" | "dash" | "s1" | "s2" | "s3" | "s4" | "pause" | "confirm" | "back" | "up" | "down" | "left" | "right" | "interact" | "debug";

const KEYS: Record<string, Action[]> = {
  Space: ["dash"],
  ShiftLeft: ["dash"],
  KeyQ: ["s1"],
  KeyE: ["s2"],
  KeyR: ["s3"],
  KeyF: ["s4"],
  Escape: ["pause", "back"],
  KeyP: ["pause"],
  Enter: ["confirm"],
  KeyJ: ["attack"],
  KeyK: ["dash"],
  KeyW: ["up"],
  KeyS: ["down"],
  KeyA: ["left"],
  KeyD: ["right"],
  ArrowUp: ["up"],
  ArrowDown: ["down"],
  ArrowLeft: ["left"],
  ArrowRight: ["right"],
  KeyG: ["interact"],
  Digit1: ["n1"],
  Digit2: ["n2"],
  Digit3: ["n3"],
  Tab: ["interact"],
  F3: ["debug"],
  Backquote: ["debug"],
};

export class Input {
  private down = new Set<Action>();
  private was = new Set<Action>();
  private pressedQ = new Set<Action>();
  mouseX = W / 2;
  mouseY = H / 2;
  mouseDown = false;
  mouseRight = false;
  /** Last device used: aiming follows the mouse or the right stick. */
  usingPad = false;
  padAimX = 0;
  padAimY = 0;
  padMoveX = 0;
  padMoveY = 0;
  private canvas: HTMLCanvasElement;
  private padPrev: boolean[] = [];
  anyKey = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    addEventListener("keydown", (e) => {
      if (e.code === "F3" || e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
      this.usingPad = false;
      this.anyKey = true;
      for (const a of KEYS[e.code] ?? []) {
        if (!this.down.has(a)) this.pressedQ.add(a);
        this.down.add(a);
      }
    });
    addEventListener("keyup", (e) => {
      for (const a of KEYS[e.code] ?? []) this.down.delete(a);
    });
    addEventListener("blur", () => {
      this.down.clear();
      this.mouseDown = this.mouseRight = false;
    });
    const pos = (e: MouseEvent) => {
      const r = canvas.getBoundingClientRect();
      this.mouseX = ((e.clientX - r.left) / r.width) * W;
      this.mouseY = ((e.clientY - r.top) / r.height) * H;
    };
    addEventListener("mousemove", (e) => {
      pos(e);
      this.usingPad = false;
    });
    addEventListener("mousedown", (e) => {
      pos(e);
      this.usingPad = false;
      this.anyKey = true;
      if (e.button === 0) {
        this.mouseDown = true;
        this.pressedQ.add("attack");
        this.pressedQ.add("confirm");
      }
      if (e.button === 2) {
        this.mouseRight = true;
        this.pressedQ.add("dash");
      }
    });
    addEventListener("mouseup", (e) => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) this.mouseRight = false;
    });
    addEventListener("contextmenu", (e) => e.preventDefault());
  }

  /** Call once per tick before reading. */
  poll() {
    this.was = this.pressedQ;
    this.pressedQ = new Set();
    this.pollPad();
  }

  private pollPad() {
    const pads = navigator.getGamepads?.() ?? [];
    const p = [...pads].find((g) => g && g.connected);
    if (!p) return;
    const dz = (v: number) => (Math.abs(v) < 0.2 ? 0 : v);
    this.padMoveX = dz(p.axes[0] ?? 0);
    this.padMoveY = dz(p.axes[1] ?? 0);
    const ax = dz(p.axes[2] ?? 0), ay = dz(p.axes[3] ?? 0);
    if (ax || ay) {
      this.padAimX = ax;
      this.padAimY = ay;
    }
    const map: [number, Action[]][] = [
      [0, ["confirm", "dash"]], // A
      [1, ["back", "s4"]], // B
      [2, ["attack"]], // X
      [3, ["interact"]], // Y
      [4, ["s1"]], // LB
      [5, ["s2"]], // RB
      [6, ["s3"]], // LT
      [7, ["attack"]], // RT
      [9, ["pause"]], // Start
      [12, ["up"]],
      [13, ["down"]],
      [14, ["left"]],
      [15, ["right"]],
    ];
    const held = new Set<Action>();
    for (const [i, acts] of map) {
      const b = p.buttons[i]?.pressed ?? false;
      if (b) for (const a of acts) held.add(a);
      if (b && !this.padPrev[i]) {
        this.usingPad = true;
        this.anyKey = true;
        for (const a of acts) this.was.add(a);
      }
      this.padPrev[i] = b;
    }
    this.padHeld = held;
    if (this.padMoveX || this.padMoveY || ax || ay) this.usingPad = true;
  }
  private padHeld = new Set<Action>();

  held(a: Action) {
    if (a === "attack" && this.mouseDown) return true;
    if (a === "dash" && this.mouseRight) return true;
    return this.down.has(a) || this.padHeld.has(a);
  }
  pressed(a: Action) {
    return this.was.has(a);
  }
  /** Movement vector, length up to 1. */
  move(): [number, number] {
    let x = (this.held("right") ? 1 : 0) - (this.held("left") ? 1 : 0);
    let y = (this.held("down") ? 1 : 0) - (this.held("up") ? 1 : 0);
    if (this.padMoveX || this.padMoveY) {
      x = this.padMoveX;
      y = this.padMoveY;
    }
    const l = Math.hypot(x, y);
    return l > 1 ? [x / l, y / l] : [x, y];
  }
  consume(a: Action) {
    this.was.delete(a);
  }
  get canvasEl() {
    return this.canvas;
  }
}
