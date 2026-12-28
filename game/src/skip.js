// Granite & Gold — Skip Varga, the crimson AI. She does not throw at random:
// every candidate shot is simulated with the real physics and graded on the
// position it leaves, so she draws to the button when the house is empty,
// takes out your shot stone when you are lying, guards a lead late in the
// end, and freezes onto your stone when a takeout would roll her out.
// A human-scale execution error is added after the plan is chosen, and it
// shrinks in the last end — Varga is beatable, not careless.

import { SHEET, distToButton, inHouse, lyingShot, scoreEnd, simulateThrow } from './physics.js';

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// Grade a simulated finish from crimson's point of view. Positive is good
// for crimson. Shot stone and counting stones dominate; a guard in front of
// a crimson counter is worth a little; leaving gold a cluster is punished.
function grade(sim, stonesBefore) {
  const result = scoreEnd(sim.stones);
  let value = 0;
  if (result.team === 'crimson') value += 3 + result.points * 2.2;
  if (result.team === 'gold') value -= 3 + result.points * 2.2;
  const lying = lyingShot(sim.stones);
  if (lying) value += lying.team === 'crimson' ? 0.8 : -0.8;
  for (const s of sim.stones) {
    if (!s.inPlay) continue;
    const d = distToButton(s);
    if (s.team === 'crimson') {
      if (d < SHEET.houseR) value += (1 - d / SHEET.houseR) * 0.9;
      // Guard: between the hog line and the house, near the centre line.
      if (s.y > SHEET.houseY + SHEET.houseR && s.y < SHEET.hogY && Math.abs(s.x - SHEET.centreX) < 70) value += 0.35;
    } else if (d < SHEET.houseR) {
      value -= (1 - d / SHEET.houseR) * 0.9;
    }
  }
  // Prefer keeping her own thrown stone in play.
  if (sim.thrown.inPlay) value += 0.25;
  void stonesBefore;
  return value;
}

function candidateShots(stones, stonesLeft, endNumber, totalEnds) {
  const shots = [];
  const goldInHouse = stones.filter((s) => s.team === 'gold' && inHouse(s));
  const lying = lyingShot(stones);
  const lateEnd = endNumber >= totalEnds;

  // Draws: a fan of lines and weights around the button, both curls.
  for (const spin of [-0.75, -0.4, 0.4, 0.75]) {
    for (const aimX of [-46, -22, 0, 22, 46]) {
      for (const power of [238, 252, 266]) {
        shots.push({ kind: 'draw', angle: Math.atan2(aimX - spin * 34, SHEET.hackY - SHEET.houseY), power, spin });
      }
    }
  }
  // Takeouts and freezes on every gold stone that matters.
  for (const target of goldInHouse) {
    const dx = target.x - SHEET.centreX;
    const dy = SHEET.hackY - target.y;
    for (const spin of [-0.35, 0.35]) {
      shots.push({ kind: 'takeout', angle: Math.atan2(dx - spin * 16, dy), power: 330, spin });
      shots.push({ kind: 'hit-and-roll', angle: Math.atan2(dx - spin * 16, dy), power: 296, spin });
      shots.push({ kind: 'freeze', angle: Math.atan2(dx - spin * 20, dy), power: 258, spin });
    }
  }
  // Guards when crimson is lying or protecting a lead late.
  if ((lying && lying.team === 'crimson') || stonesLeft <= 2) {
    for (const aimX of [-30, 0, 30]) {
      for (const spin of [-0.5, 0.5]) {
        shots.push({ kind: 'guard', angle: Math.atan2(aimX - spin * 26, SHEET.hackY - (SHEET.houseY + 150)), power: 218, spin });
      }
    }
  }
  // Peel guards that block the house when gold is lying behind one.
  const guards = stones.filter(
    (s) => s.team === 'gold' && s.inPlay && s.y > SHEET.houseY + SHEET.houseR && s.y < SHEET.hogY,
  );
  for (const guard of guards) {
    const dx = guard.x - SHEET.centreX;
    const dy = SHEET.hackY - guard.y;
    shots.push({ kind: 'peel', angle: Math.atan2(dx, dy), power: 348, spin: 0.2 });
  }
  if (lateEnd) {
    // Last end: extra draw weights, she plays for the win not the blank.
    for (const power of [244, 258]) {
      shots.push({ kind: 'draw', angle: 0, power, spin: 0.55 });
      shots.push({ kind: 'draw', angle: 0, power, spin: -0.55 });
    }
  }
  return shots;
}

// Choose and execute a shot plan. `errorScale` 1 is club level; the caller
// lowers it in the final end. Returns { angle, power, spin, kind, call }.
export function planShot(stones, stonesLeft, endNumber, totalEnds, errorScale) {
  let best = null;
  for (const shot of candidateShots(stones, stonesLeft, endNumber, totalEnds)) {
    const sim = simulateThrow(stones, 'crimson', shot.angle, shot.power, shot.spin);
    const value = grade(sim, stones) + Math.random() * 0.12;
    if (!best || value > best.value) best = { ...shot, value };
  }
  const err = errorScale ?? 1;
  const angle = best.angle + (Math.random() + Math.random() - 1) * 0.011 * err;
  const power = clamp(best.power + (Math.random() + Math.random() - 1) * 7.5 * err, 180, 380);
  const spin = clamp(best.spin + (Math.random() - 0.5) * 0.16 * err, -1, 1);
  const calls = {
    draw: 'Varga calls the draw to the button.',
    takeout: 'Varga points at your shot stone — takeout weight.',
    'hit-and-roll': 'Varga calls hit-and-roll.',
    freeze: 'Varga freezes onto your stone.',
    guard: 'Varga puts up a guard.',
    peel: 'Varga peels the guard away.',
  };
  return { angle, power, spin, kind: best.kind, call: calls[best.kind] || 'Varga delivers.' };
}
