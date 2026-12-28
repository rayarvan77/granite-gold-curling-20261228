// Granite & Gold — sheet geometry and stone physics, kept free of canvas and
// DOM so the same rules drive the live game, the AI's shot planning and the
// headless logic checks. Units are canvas pixels and seconds.
//
// The sheet is seen from above: the house sits near the top, the hack near
// the bottom, and every stone travels upward. Friction is a constant
// deceleration (pebbled ice), curl is a lateral acceleration that grows as
// the stone slows — the late bend real curlers play for — and sweeping
// temporarily cuts friction while straightening the curl.

export const SHEET = {
  left: 356,
  right: 924,
  top: 26,
  bottom: 694,
  centreX: 640,
  houseX: 640,
  houseY: 178,
  houseR: 112, // outer (12-foot) ring
  ring8: 76,
  ring4: 40,
  buttonR: 15,
  hogY: 336, // far hog line
  teeY: 178,
  backY: 52, // back line behind the house
  hackY: 648,
  stoneR: 17,
};

export const TEAMS = {
  gold: { id: 'gold', name: 'GOLD', skip: 'You', handle: '#f2b21b', handleDark: '#b97e08', glow: '#ffd75e' },
  crimson: { id: 'crimson', name: 'CRIMSON', skip: 'Skip Varga', handle: '#d9364a', handleDark: '#8f1d2e', glow: '#ff7a8c' },
};

export const FRICTION = 68; // px/s^2 on unswept ice (draw weight ~256 px/s reaches the button)
export const SWEPT_FRICTION = 34; // px/s^2 while the brushes are working
export const MAX_CURL = 30; // px/s^2 of lateral bend at walking pace
export const STOP_SPEED = 4; // below this a stone is at rest

let nextStoneId = 1;

export function makeStone(team, x, y) {
  return {
    id: nextStoneId++,
    team,
    x,
    y,
    vx: 0,
    vy: 0,
    spin: 0, // -1..1, sign picks the curl direction
    angle: Math.random() * Math.PI * 2, // handle orientation, purely visual
    moving: false,
    inPlay: true,
    touched: false, // has struck another stone (hog-line rule)
  };
}

export function speedOf(stone) {
  return Math.hypot(stone.vx, stone.vy);
}

export function distToButton(stone) {
  return Math.hypot(stone.x - SHEET.houseX, stone.y - SHEET.houseY);
}

export function inHouse(stone) {
  return stone.inPlay && distToButton(stone) <= SHEET.houseR + SHEET.stoneR;
}

// Advance every moving stone by dt seconds. `sweep` is 0..1 brush intensity
// applied to the delivered stone only. Returns impact events for sound and
// commentary: { type: 'hit', strength, a, b } and { type: 'out', stone }.
export function stepStones(stones, dt, delivered, sweep) {
  const events = [];
  const sub = Math.max(1, Math.ceil(dt / (1 / 240)));
  const h = dt / sub;
  for (let s = 0; s < sub; s++) {
    for (const stone of stones) {
      if (!stone.inPlay || !stone.moving) continue;
      const speed = speedOf(stone);
      if (speed <= STOP_SPEED) {
        stone.vx = 0;
        stone.vy = 0;
        stone.moving = false;
        continue;
      }
      const swept = stone === delivered ? sweep : 0;
      const friction = FRICTION + (SWEPT_FRICTION - FRICTION) * swept;
      // Curl: lateral acceleration perpendicular to travel, stronger as the
      // stone slows, damped while sweeping (brushes hold the line).
      const curlAccel = stone.spin * MAX_CURL * Math.max(0, 1 - speed / 340) * (1 - 0.55 * swept);
      const px = -stone.vy / speed;
      const py = stone.vx / speed;
      stone.vx += px * curlAccel * h;
      stone.vy += py * curlAccel * h;
      const drag = Math.max(0, speed - friction * h) / speed;
      stone.vx *= drag;
      stone.vy *= drag;
      stone.x += stone.vx * h;
      stone.y += stone.vy * h;
      stone.angle += stone.spin * h * 0.9;
      // Out of play: through the back, or off either side of the sheet.
      if (stone.y < SHEET.backY - SHEET.stoneR || stone.x < SHEET.left - 6 || stone.x > SHEET.right + 6 || stone.y > SHEET.bottom + 30) {
        stone.inPlay = false;
        stone.moving = false;
        stone.vx = 0;
        stone.vy = 0;
        events.push({ type: 'out', stone });
      }
    }
    // Equal-mass elastic collisions with a whisper of energy loss, so a
    // takeout transfers almost everything and rolls stay believable.
    for (let i = 0; i < stones.length; i++) {
      const a = stones[i];
      if (!a.inPlay) continue;
      for (let j = i + 1; j < stones.length; j++) {
        const b = stones[j];
        if (!b.inPlay) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const min = SHEET.stoneR * 2;
        if (dist === 0 || dist >= min) continue;
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = (min - dist) / 2;
        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;
        const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (rel <= 0) continue;
        const impulse = rel * 0.96;
        a.vx -= impulse * nx;
        a.vy -= impulse * ny;
        b.vx += impulse * nx;
        b.vy += impulse * ny;
        a.moving = speedOf(a) > STOP_SPEED;
        b.moving = speedOf(b) > STOP_SPEED;
        a.touched = true;
        b.touched = true;
        events.push({ type: 'hit', strength: Math.min(1, rel / 260), a, b });
      }
    }
  }
  return events;
}

export function anyMoving(stones) {
  return stones.some((s) => s.inPlay && s.moving);
}

// Hog-line rule, simplified for pace: a delivered stone that stops short of
// the far hog line without touching anything is removed from play.
export function applyHogRule(stone) {
  if (stone && stone.inPlay && !stone.touched && stone.y - SHEET.stoneR > SHEET.hogY) {
    stone.inPlay = false;
    return true;
  }
  return false;
}

// Score an end: only the team with the stone closest to the button scores,
// one point per stone closer than the opponent's best. Stones must be in
// the house to count. Returns { team|null, points, counting: [stones] }.
export function scoreEnd(stones) {
  const inPlay = stones.filter(inHouse).sort((a, b) => distToButton(a) - distToButton(b));
  if (inPlay.length === 0) return { team: null, points: 0, counting: [] };
  const winner = inPlay[0].team;
  const counting = [];
  for (const stone of inPlay) {
    if (stone.team !== winner) break;
    counting.push(stone);
  }
  return { team: winner, points: counting.length, counting };
}

// Who is lying shot right now, for the live "lying" readout.
export function lyingShot(stones) {
  const inPlay = stones.filter(inHouse).sort((a, b) => distToButton(a) - distToButton(b));
  if (inPlay.length === 0) return null;
  const result = scoreEnd(stones);
  return { team: result.team, points: result.points, stone: inPlay[0] };
}

// Simulate a delivery without touching the real stones: used for the aim
// trajectory preview and by the AI to grade candidate shots. Returns the
// path points and where the thrown stone would finish.
export function simulateThrow(stones, team, angle, power, spin) {
  const ghost = stones
    .filter((s) => s.inPlay)
    .map((s) => ({ ...s, vx: 0, vy: 0, moving: false }));
  const thrown = makeStone(team, SHEET.centreX, SHEET.hackY);
  thrown.vx = Math.sin(angle) * power;
  thrown.vy = -Math.cos(angle) * power;
  thrown.spin = spin;
  thrown.moving = true;
  const all = [...ghost, thrown];
  const path = [{ x: thrown.x, y: thrown.y }];
  let t = 0;
  while (anyMoving(all) && t < 14) {
    stepStones(all, 1 / 60, thrown, 0);
    t += 1 / 60;
    if (path.length === 0 || Math.hypot(thrown.x - path[path.length - 1].x, thrown.y - path[path.length - 1].y) > 14) {
      path.push({ x: thrown.x, y: thrown.y });
    }
  }
  return { path, thrown, stones: all, result: scoreEnd(all) };
}
