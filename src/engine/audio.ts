// Sound: ZzFX (MIT, Frank Force) for effects, built once per preset and replayed at small random pitches, and a
// tiny chiptune sequencer for music, both behind master volumes from the settings.

import { ZZFX } from "zzfx";

const Z = ZZFX as any;

// ZzFX parameter lists: volume, randomness, frequency, attack, sustain, release, shape, shapeCurve, slide, deltaSlide,
// pitchJump, pitchJumpTime, repeatTime, noise, modulation, bitCrush, delay, sustainVolume, decay, tremolo, filter
const PRESETS: Record<string, number[]> = {
  swing: [0.45, 0, 640, 0.005, 0.02, 0.08, 4, 2.2, -9, 0, 0, 0, 0, 1.2, 0, 0, 0, 0.6, 0.02, 0, 1400],
  swing2: [0.45, 0, 520, 0.005, 0.03, 0.1, 4, 2.2, -7, 0, 0, 0, 0, 1.4, 0, 0, 0, 0.6, 0.03, 0, 1200],
  hit: [0.9, 0, 150, 0, 0.02, 0.11, 2, 1.6, -6, 0, 0, 0, 0, 1.1, 0, 0.15, 0, 0.7, 0.02],
  heavy: [1.3, 0, 80, 0, 0.05, 0.32, 4, 1.4, -2, 0, 0, 0, 0, 1.3, 0, 0.3, 0, 0.6, 0.05],
  crit: [1.1, 0, 260, 0, 0.03, 0.2, 2, 2, -4, 0, 120, 0.02, 0, 1, 0, 0.2, 0.04, 0.6],
  dash: [0.5, 0, 380, 0.02, 0.04, 0.14, 4, 1.2, 5, 0, 0, 0, 0, 2.2, 0, 0, 0, 0.5, 0, 0, 2400],
  hurt: [1, 0, 200, 0, 0.05, 0.22, 2, 2.4, -12, 0, 0, 0, 0, 0.6, 0, 0.35, 0, 0.6],
  fire: [0.9, 0, 110, 0.03, 0.18, 0.4, 4, 1, -1, 0, 0, 0, 0, 1.6, 0, 0.25, 0, 0.6, 0.1],
  ice: [0.7, 0, 1500, 0, 0.04, 0.32, 1, 2.5, -22, 0, 640, 0.03, 0, 0, 0, 0, 0.05, 0.5],
  shatter: [0.8, 0, 1900, 0, 0.02, 0.35, 4, 1, -30, 0, 0, 0, 0.02, 0.3, 0, 0, 0.03, 0.5],
  zap: [0.7, 0, 950, 0, 0.06, 0.18, 2, 0.6, 0, 0, 0, 0, 0.03, 3.2, 0, 0.4, 0, 0.6],
  thunder: [1.4, 0, 70, 0.01, 0.25, 0.7, 4, 0.8, -1, 0, 0, 0, 0, 2.5, 0, 0.6, 0.1, 0.6, 0.1],
  boom: [1.5, 0, 55, 0.01, 0.2, 0.7, 4, 1, -2, 0, 0, 0, 0, 1.3, 0, 0.5, 0, 0.5, 0.1],
  holy: [0.7, 0, 760, 0.06, 0.25, 0.5, 0, 1.5, 0, 0, 380, 0.12, 0, 0, 0, 0, 0.12, 0.6, 0, 0.1],
  shadow: [0.9, 0, 75, 0.1, 0.3, 0.6, 3, 1, -1, 0, 0, 0, 0, 0.6, 9, 0.1, 0, 0.6],
  poison: [0.6, 0, 240, 0.05, 0.2, 0.3, 4, 0.5, 1, 0, 0, 0, 0.12, 0.8, 0, 0, 0, 0.5],
  earth: [1.3, 0, 45, 0.01, 0.2, 0.5, 4, 0.6, -1, 0, 0, 0, 0, 0.9, 0, 0.6, 0, 0.6, 0.12],
  arcane: [0.6, 0, 600, 0.02, 0.12, 0.3, 0, 2, 3, 0, 0, 0, 0.05, 0, 6, 0, 0.06, 0.5],
  coin: [0.4, 0, 1250, 0, 0.03, 0.14, 1, 1.6, 0, 0, 640, 0.04],
  heal: [0.55, 0, 520, 0.05, 0.15, 0.35, 0, 1.4, 0, 0, 260, 0.08, 0, 0, 0, 0, 0.1, 0.6],
  ui: [0.35, 0, 900, 0, 0.015, 0.05, 1, 1.8],
  uiMove: [0.25, 0, 620, 0, 0.01, 0.04, 1, 1.4],
  confirm: [0.55, 0, 560, 0, 0.06, 0.18, 1, 2, 0, 0, 380, 0.06],
  door: [0.7, 0, 90, 0.08, 0.3, 0.4, 2, 1.2, 0.6, 0, 0, 0, 0, 0.4],
  shoot: [0.4, 0, 420, 0, 0.04, 0.12, 2, 2, -14],
  die: [0.8, 0, 190, 0, 0.08, 0.35, 4, 1, -3, 0, 0, 0, 0, 1.2, 0, 0.2, 0, 0.5],
  spawn: [0.5, 0, 160, 0.2, 0.2, 0.4, 3, 1, 2, 0, 0, 0, 0, 0.3, 4, 0, 0.1, 0.5],
  charge: [0.5, 0, 200, 0.4, 0.1, 0.1, 0, 1, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0.5],
  bossRoar: [1.4, 0, 50, 0.2, 0.6, 0.8, 3, 1, -0.4, 0, 0, 0, 0, 1.2, 4, 0.3, 0.1, 0.7, 0.2, 0.1],
  card: [0.45, 0, 300, 0.01, 0.05, 0.25, 4, 1, 4, 0, 0, 0, 0, 3, 0, 0, 0, 0.5, 0, 0, 3000],
  levelup: [0.6, 0, 440, 0.02, 0.2, 0.4, 1, 1.5, 0, 0, 220, 0.07, 0.07, 0, 0, 0, 0, 0.6],
};

const built = new Map<string, Float32Array>();

export class Audio {
  sfxVol = 0.7;
  musicVol = 0.5;
  private lastPlay = new Map<string, number>();
  music = new Music();

  get ctx(): AudioContext {
    return Z.audioContext;
  }
  unlock() {
    if (this.ctx.state !== "running") this.ctx.resume();
  }

  play(name: string, opts: { vol?: number; pitch?: number; pan?: number; jitter?: number } = {}) {
    if (this.sfxVol <= 0 || this.ctx.state !== "running") return;
    const now = performance.now();
    // the same sound piling up within a frame or two only gets louder, not better
    if (now - (this.lastPlay.get(name) ?? 0) < 35) return;
    this.lastPlay.set(name, now);
    const p = PRESETS[name];
    if (!p) return;
    let s = built.get(name);
    if (!s) {
      built.set(name, (s = Z.buildSamples(...p)));
    }
    const j = opts.jitter ?? 0.06;
    const rate = (opts.pitch ?? 1) * (1 + (Math.random() * 2 - 1) * j);
    Z.volume = 0.32 * this.sfxVol;
    Z.playSamples([s], opts.vol ?? 1, rate, Math.max(-1, Math.min(1, opts.pan ?? 0)));
  }

  setMusicVol(v: number) {
    this.musicVol = v;
    this.music.setVolume(v);
  }
}

// ---- music: a small step sequencer with lookahead scheduling

type Song = { bpm: number; steps: number; tracks: { wave: OscillatorType | "noise"; vol: number; notes: (number | null)[]; len?: number; detune?: number; cut?: number }[] };

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function arp(chords: number[][], pattern: number[], octave = 0): (number | null)[] {
  const out: (number | null)[] = [];
  for (const ch of chords) for (const p of pattern) out.push(p < 0 ? null : ch[p % ch.length] + 12 * Math.floor(p / ch.length) + octave);
  return out;
}
function hold(chords: number[][], per: number, idx = 0, octave = 0): (number | null)[] {
  const out: (number | null)[] = [];
  for (const ch of chords) for (let i = 0; i < per; i++) out.push(i === 0 ? ch[idx] + octave : null);
  return out;
}

// A minor: i - VI - III - VII, then iv - v
const SPIRE_CH = [
  [57, 60, 64],
  [53, 57, 60],
  [48, 52, 55],
  [55, 59, 62],
  [57, 60, 64],
  [53, 57, 60],
  [50, 53, 57],
  [52, 56, 59],
];
const BOSS_CH = [
  [50, 53, 57],
  [50, 53, 57],
  [46, 50, 53],
  [48, 52, 55],
  [50, 53, 57],
  [50, 53, 57],
  [45, 49, 52],
  [45, 49, 52],
];
const TITLE_CH = [
  [45, 48, 52],
  [41, 45, 48],
  [43, 47, 50],
  [40, 44, 47],
];

export const SONGS: Record<string, Song> = {
  title: {
    bpm: 72,
    steps: 64,
    tracks: [
      { wave: "triangle", vol: 0.22, notes: hold(TITLE_CH, 16, 0, -12), len: 3.2 },
      { wave: "sine", vol: 0.1, notes: arp(TITLE_CH, [0, 1, 2, 4, 2, 1, -1, -1, 0, 1, 2, 4, 5, 4, -1, -1], 12), len: 0.9 },
      { wave: "square", vol: 0.025, notes: hold(TITLE_CH, 16, 2, 12), len: 3, detune: 7 },
    ],
  },
  spire: {
    bpm: 104,
    steps: 128,
    tracks: [
      { wave: "triangle", vol: 0.26, notes: arp(SPIRE_CH, [0, -1, 0, -1, 0, -1, 0, 0, 0, -1, 0, -1, 0, -1, 3, -1], -24), len: 0.22 },
      { wave: "square", vol: 0.045, notes: arp(SPIRE_CH, [0, 1, 2, 1, 3, 2, 1, 2, 0, 1, 2, 4, 3, 2, 1, -1], 0), len: 0.14, cut: 2200 },
      { wave: "sine", vol: 0.1, notes: hold(SPIRE_CH, 16, 2, 12), len: 1.6 },
      { wave: "noise", vol: 0.05, notes: Array.from({ length: 128 }, (_, i) => (i % 4 === 2 ? 1 : i % 8 === 0 ? 2 : null)), len: 0.05 },
    ],
  },
  boss: {
    bpm: 148,
    steps: 128,
    tracks: [
      { wave: "sawtooth", vol: 0.12, notes: arp(BOSS_CH, [0, 0, 3, 0, 0, 3, 0, 2, 0, 0, 3, 0, 1, 0, 2, 1], -24), len: 0.1, cut: 900 },
      { wave: "square", vol: 0.05, notes: arp(BOSS_CH, [3, -1, 2, 3, 4, -1, 3, 2, 5, 4, 3, -1, 2, 1, 0, -1], 0), len: 0.12, cut: 2600 },
      { wave: "triangle", vol: 0.12, notes: hold(BOSS_CH, 8, 2, 12), len: 0.9 },
      { wave: "noise", vol: 0.07, notes: Array.from({ length: 128 }, (_, i) => (i % 4 === 0 ? 2 : i % 2 === 1 ? 1 : null)), len: 0.04 },
    ],
  },
  victory: {
    bpm: 96,
    steps: 32,
    tracks: [
      { wave: "triangle", vol: 0.24, notes: hold([[48, 52, 55], [53, 57, 60], [55, 59, 62], [48, 52, 55]], 8, 0, -12), len: 1.5 },
      { wave: "square", vol: 0.05, notes: arp([[48, 52, 55], [53, 57, 60], [55, 59, 62], [48, 52, 55]], [0, 1, 2, 3, 2, 1, 2, 3], 12), len: 0.2, cut: 3000 },
    ],
  },
};

class Music {
  private gain: GainNode | null = null;
  private song: Song | null = null;
  private name = "";
  private step = 0;
  private nextTime = 0;
  private timer: number | null = null;
  private vol = 0.5;
  private noiseBuf: AudioBuffer | null = null;

  private get ctx(): AudioContext {
    return Z.audioContext;
  }
  setVolume(v: number) {
    this.vol = v;
    if (this.gain) this.gain.gain.setTargetAtTime(v * 0.55, this.ctx.currentTime, 0.1);
  }
  play(name: string) {
    if (this.name === name) return;
    this.name = name;
    const ctx = this.ctx;
    if (this.gain) {
      const old = this.gain;
      old.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
      setTimeout(() => old.disconnect(), 1500);
    }
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.gain.setTargetAtTime(this.vol * 0.55, ctx.currentTime + 0.05, 0.5);
    this.gain.connect(ctx.destination);
    this.song = SONGS[name] ?? null;
    this.step = 0;
    this.nextTime = ctx.currentTime + 0.1;
    if (this.timer === null) this.timer = window.setInterval(() => this.schedule(), 50);
  }
  stop() {
    this.play("__none__");
  }
  private schedule() {
    const ctx = this.ctx, song = this.song;
    if (!song || !this.gain || ctx.state !== "running") return;
    const dur = 60 / song.bpm / 4;
    while (this.nextTime < ctx.currentTime + 0.2) {
      for (const tr of song.tracks) {
        const n = tr.notes[this.step % tr.notes.length];
        if (n === null || n === undefined) continue;
        this.note(tr, n, this.nextTime, (tr.len ?? 0.2) * (60 / song.bpm));
      }
      this.nextTime += dur;
      this.step = (this.step + 1) % song.steps;
    }
  }
  private note(tr: Song["tracks"][number], n: number, t: number, len: number) {
    const ctx = this.ctx, g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(tr.vol, t + 0.008);
    g.gain.setTargetAtTime(0, t + len * 0.6, len * 0.35 + 0.01);
    let out: AudioNode = g;
    if (tr.cut) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = tr.cut;
      g.connect(f);
      out = f;
    }
    out.connect(this.gain!);
    if (tr.wave === "noise") {
      if (!this.noiseBuf) {
        this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.2, ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      const s = ctx.createBufferSource();
      s.buffer = this.noiseBuf;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = n === 2 ? 1800 : 6000;
      s.connect(hp).connect(g);
      s.start(t);
      s.stop(t + len + 0.1);
      return;
    }
    const o = ctx.createOscillator();
    o.type = tr.wave;
    o.frequency.value = mtof(n);
    if (tr.detune) o.detune.value = tr.detune;
    o.connect(g);
    o.start(t);
    o.stop(t + len * 2 + 0.3);
  }
}

export const audio = new Audio();
