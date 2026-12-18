// Node has no Web Audio: a do-nothing AudioContext lets the audio module load.
class FakeAudioContext {
  sampleRate = 44100;
  currentTime = 0;
  state = "suspended";
  destination = {};
  createBuffer() { return { getChannelData: () => new Float32Array(1) }; }
  createBufferSource() { return { connect() {}, start() {}, stop() {}, buffer: null }; }
  createGain() { return { connect() {}, gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} } }; }
  createStereoPanner() { return { connect() {}, pan: { value: 0 } }; }
  resume() { return Promise.resolve(); }
}
(globalThis as any).AudioContext = FakeAudioContext;
