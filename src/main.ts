// Ashen Spire: boot, then a fixed 60 Hz simulation with a render on every animation frame.

import { loadFonts } from "./engine/text";
import { Game } from "./game/game";

const STEP = 1 / 60;

async function boot() {
  const canvas = document.getElementById("screen") as HTMLCanvasElement;
  await loadFonts();
  const game = new Game(canvas);
  document.getElementById("boot")?.remove();
  (window as any).__game = game;
  let last = performance.now(), acc = 0, fpsT = 0, frames = 0;
  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    acc += dt;
    let n = 0;
    while (acc >= STEP && n < 4) {
      game.update(STEP);
      acc -= STEP;
      n++;
    }
    if (n === 4) acc = 0;
    game.draw();
    frames++;
    fpsT += dt;
    if (fpsT >= 0.5) {
      game.fps = frames / fpsT;
      frames = 0;
      fpsT = 0;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

boot();
