// Granite & Gold — all sound is synthesised with WebAudio oscillators and
// filtered noise. No audio assets, no network. The context is created lazily
// on the first user gesture so browsers never block it, and every cue is a
// short envelope so a busy end never turns into a wall of noise.

let ctx = null;
let master = null;
let muted = false;

function ensure() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return true;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.5;
  master.connect(ctx.destination);
  return true;
}

export function unlockAudio() {
  if (!muted) ensure();
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}

export function isMuted() {
  return muted;
}

function tone(freq, dur, type, vol, slideTo) {
  if (muted || !ensure()) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(vol, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.05);
}

function noiseBurst(dur, vol, lowpassHz) {
  if (muted || !ensure()) return;
  const t = ctx.currentTime;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = lowpassHz;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(filter).connect(gain).connect(master);
  src.start(t);
}

// Stone leaves the hand: a soft granite rumble over the pebble.
export function releaseSound() {
  noiseBurst(0.55, 0.16, 420);
  tone(96, 0.4, 'sine', 0.10, 64);
}

// Granite on granite. Pitch and loudness follow the impact speed so a gentle
// tap and a full takeout never sound the same.
export function clackSound(strength) {
  const s = Math.min(1, Math.max(0.08, strength));
  tone(1450 + s * 900, 0.09, 'triangle', 0.10 + s * 0.22, 900);
  noiseBurst(0.06, 0.05 + s * 0.14, 5200);
}

// Brushes on ice while sweeping; called on a throttle from the main loop.
export function sweepSound(intensity) {
  noiseBurst(0.16, 0.03 + Math.min(1, intensity) * 0.07, 2600);
}

// A stone slides out of play.
export function outSound() {
  tone(320, 0.28, 'sine', 0.08, 150);
}

// End scored: a small two-note chime, brighter when the player scores.
export function scoreSound(playerScored, points) {
  const base = playerScored ? 660 : 440;
  tone(base, 0.22, 'triangle', 0.16);
  setTimeout(() => tone(base * 1.335, 0.3, 'triangle', 0.16), 130);
  if (points >= 3) setTimeout(() => tone(base * 2, 0.42, 'triangle', 0.15), 270);
}

// Match won / lost sting.
export function fanfareSound(won) {
  const notes = won ? [523, 659, 784, 1047] : [392, 370, 330, 262];
  notes.forEach((n, i) => setTimeout(() => tone(n, 0.38, 'triangle', 0.16), i * 150));
}

// UI tick for power / curl adjustments.
export function tickSound() {
  tone(880, 0.045, 'square', 0.035);
}
