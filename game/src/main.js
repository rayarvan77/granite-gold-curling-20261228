// Granite & Gold — Championship Curling.
// A complete top-down curling match in one canvas: four ends, six stones a
// side per end, hammer passing to the team that did not score, a planning
// AI skip, real curl and sweeping, takeouts, guards, freezes and proper
// house scoring. Mouse aims, wheel / W-S set the weight, A-D set the curl,
// click or Space delivers, and holding + scrubbing the mouse sweeps.
//
// Screenshot scenes (?shot=aim|sweep|score|hammer) pose the game's own
// renderer in mid-match states so the entry screenshots are real renders.

import { SHEET, TEAMS, makeStone, stepStones, anyMoving, applyHogRule, scoreEnd, lyingShot, simulateThrow, distToButton } from './physics.js';
import { planShot } from './skip.js';
import { unlockAudio, toggleMute, isMuted, releaseSound, clackSound, sweepSound, outSound, scoreSound, fanfareSound, tickSound } from './audio.js';

const canvas = document.getElementById('rink');
const ctx = canvas.getContext('2d');
const W = 1280;
const H = 720;
const TOTAL_ENDS = 4;
const STONES_PER_END = 6;

const params = new URLSearchParams(location.search);
const shotScene = params.get('shot');

const game = {
  state: 'title', // title | aim | sliding | aiWait | endScore | gameOver
  end: 1,
  hammer: 'crimson',
  scores: { gold: 0, crimson: 0 },
  endScores: [], // { gold, crimson } per finished end
  stones: [],
  thrown: { gold: 0, crimson: 0 },
  turn: 'gold',
  delivered: null,
  aimAngle: 0.02,
  power: 0.32, // 0..1 slider
  curl: 0.55, // -1..1
  sweep: 0,
  sweeping: false,
  trail: [],
  particles: [],
  message: '',
  messageUntil: 0,
  log: [],
  aiTimer: 0,
  endResult: null,
  winner: null,
  time: 0,
  lastClack: 0,
  lastSweepSound: 0,
  demo: Boolean(shotScene),
};

const mouse = { x: SHEET.centreX, y: 300, down: false, lastX: 0, lastY: 0, scrub: 0 };
const keys = new Set();
const buttons = [];

function powerToSpeed(p) {
  // Slider 0..1 maps to delivery speed: 200 is a dying guard that barely
  // crosses the hog line, ~256 is button weight, 375 is a full peel.
  return 200 + p * 175;
}

function say(text) {
  game.message = text;
  game.messageUntil = game.time + 3.4;
  game.log.unshift(text);
  game.log = game.log.slice(0, 5);
}

function other(team) {
  return team === 'gold' ? 'crimson' : 'gold';
}

function firstThrower() {
  return other(game.hammer);
}

function resetMatch() {
  game.end = 1;
  game.hammer = 'crimson'; // you throw first, Varga holds last stone
  game.scores = { gold: 0, crimson: 0 };
  game.endScores = [];
  game.winner = null;
  game.log = [];
  startEnd();
  say('End 1 — you throw first, Varga has the hammer.');
}

function startEnd() {
  game.stones = [];
  game.thrown = { gold: 0, crimson: 0 };
  game.delivered = null;
  game.trail = [];
  game.particles = [];
  game.endResult = null;
  game.turn = firstThrower();
  beginTurn();
}

function beginTurn() {
  if (game.thrown.gold >= STONES_PER_END && game.thrown.crimson >= STONES_PER_END) {
    finishEnd();
    return;
  }
  game.delivered = null;
  game.sweep = 0;
  if (game.turn === 'gold') {
    game.state = 'aim';
    game.aimAngle = 0.015;
    game.power = 0.32;
    game.curl = 0.55;
  } else {
    game.state = 'aiWait';
    game.aiTimer = 1.15;
  }
}

function deliver(team, angle, speed, spin) {
  const stone = makeStone(team, SHEET.centreX, SHEET.hackY);
  stone.vx = Math.sin(angle) * speed;
  stone.vy = -Math.cos(angle) * speed;
  stone.spin = spin;
  stone.moving = true;
  game.stones.push(stone);
  game.delivered = stone;
  game.thrown[team]++;
  game.state = 'sliding';
  game.sweep = 0;
  releaseSound();
  return stone;
}

function playerDeliver() {
  if (game.state !== 'aim') return;
  unlockAudio();
  deliver('gold', game.aimAngle, powerToSpeed(game.power), game.curl);
  const weight = game.power < 0.24 ? 'Guard weight…' : game.power > 0.72 ? 'Takeout weight!' : 'Draw weight…';
  say(weight + ' Sweep to carry it further!');
}

function aiDeliver() {
  const left = STONES_PER_END - game.thrown.crimson;
  const errorScale = game.end >= TOTAL_ENDS ? 0.72 : 1;
  const plan = planShot(game.stones, left, game.end, TOTAL_ENDS, errorScale);
  say(plan.call);
  deliver('crimson', plan.angle, plan.power, plan.spin);
}

function settleDelivery() {
  const stone = game.delivered;
  if (stone && applyHogRule(stone)) {
    say('Short of the hog line — stone removed.');
    outSound();
  }
  game.delivered = null;
  game.sweep = 0;
  const lying = lyingShot(game.stones);
  if (lying) {
    say(`${TEAMS[lying.team].name} lying ${lying.points} — ${Math.round(distToButton(lying.stone))}px from the button.`);
  }
  game.turn = other(game.turn);
  // Skip a team that has thrown all its stones (hammer order keeps this rare).
  if (game.thrown[game.turn] >= STONES_PER_END && game.thrown[other(game.turn)] < STONES_PER_END) {
    game.turn = other(game.turn);
  }
  beginTurn();
}

function finishEnd() {
  const result = scoreEnd(game.stones);
  game.endResult = result;
  const row = { gold: 0, crimson: 0 };
  if (result.team) {
    row[result.team] = result.points;
    game.scores[result.team] += result.points;
    game.hammer = other(result.team); // hammer passes to the team that did not score
  }
  game.endScores.push(row);
  if (result.team) {
    say(`${TEAMS[result.team].name} scores ${result.points} in end ${game.end}.`);
    scoreSound(result.team === 'gold', result.points);
  } else {
    say(`Blank end — hammer stays with ${TEAMS[game.hammer].name}.`);
    scoreSound(false, 0);
  }
  if (game.end >= TOTAL_ENDS && game.scores.gold !== game.scores.crimson) {
    game.winner = game.scores.gold > game.scores.crimson ? 'gold' : 'crimson';
    game.state = 'gameOver';
    fanfareSound(game.winner === 'gold');
  } else {
    game.state = 'endScore';
  }
}

function nextEnd() {
  if (game.end >= TOTAL_ENDS) {
    // Tied after four: one extra end, hammer unchanged.
    game.end = TOTAL_ENDS + 1;
    say('Tied match — extra end decides it!');
  } else {
    game.end++;
    say(`End ${game.end} — hammer with ${TEAMS[game.hammer].name}.`);
  }
  startEnd();
}

// ---------------------------------------------------------------- physics

function update(dt) {
  game.time += dt;
  if (game.demo) return; // posed screenshot scenes hold still
  if (game.state === 'aiWait') {
    game.aiTimer -= dt;
    if (game.aiTimer <= 0) aiDeliver();
  }
  if (game.state === 'aim') {
    if (keys.has('arrowleft')) game.aimAngle -= dt * 0.09;
    if (keys.has('arrowright')) game.aimAngle += dt * 0.09;
    if (keys.has('arrowup') || keys.has('w')) game.power = Math.min(1, game.power + dt * 0.55);
    if (keys.has('arrowdown') || keys.has('s')) game.power = Math.max(0, game.power - dt * 0.55);
    if (keys.has('a')) game.curl = Math.max(-1, game.curl - dt * 1.6);
    if (keys.has('d')) game.curl = Math.min(1, game.curl + dt * 1.6);
    game.aimAngle = Math.max(-0.17, Math.min(0.17, game.aimAngle));
  }
  if (game.state === 'sliding') {
    // Sweeping: hold mouse / Space and scrub. Scrub speed feeds intensity;
    // a steady hold alone still gives a light brush.
    const held = mouse.down || keys.has(' ');
    if (game.delivered && game.delivered.team === 'gold') {
      const target = held ? Math.min(1, 0.35 + mouse.scrub) : 0;
      game.sweep += (target - game.sweep) * Math.min(1, dt * 7);
    } else if (game.delivered) {
      // Varga's sweepers work when her stone is dying short of the house.
      const d = distToButton(game.delivered);
      const speed = Math.hypot(game.delivered.vx, game.delivered.vy);
      game.sweep = speed > 12 && speed < 120 && d > 60 ? 0.55 : 0.12;
    }
    mouse.scrub = Math.max(0, mouse.scrub - dt * 2.4);
    game.sweeping = game.sweep > 0.18;
    if (game.sweeping && game.delivered && game.delivered.inPlay) {
      const s = game.delivered;
      game.trail.push({ x: s.x, y: s.y - SHEET.stoneR - 4, w: 26 + game.sweep * 22, life: 1, team: s.team });
      if (game.trail.length > 260) game.trail.shift();
      for (let i = 0; i < 2; i++) {
        game.particles.push({
          x: s.x + (Math.random() - 0.5) * 44,
          y: s.y - SHEET.stoneR - Math.random() * 14,
          vx: (Math.random() - 0.5) * 46,
          vy: -20 - Math.random() * 36,
          life: 0.5 + Math.random() * 0.4,
        });
      }
      if (game.time - game.lastSweepSound > 0.22) {
        sweepSound(game.sweep);
        game.lastSweepSound = game.time;
      }
    }
    const events = stepStones(game.stones, dt, game.delivered, game.sweep);
    for (const ev of events) {
      if (ev.type === 'hit' && game.time - game.lastClack > 0.07) {
        clackSound(ev.strength);
        game.lastClack = game.time;
        if (ev.strength > 0.55) say('Granite on granite — big hit!');
      }
      if (ev.type === 'out') outSound();
    }
    if (!anyMoving(game.stones)) settleDelivery();
  }
  for (const t of game.trail) t.life -= dt * 0.16;
  game.trail = game.trail.filter((t) => t.life > 0);
  for (const p of game.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
  }
  game.particles = game.particles.filter((p) => p.life > 0);
}

// ----------------------------------------------------------------- render

const pebble = [];
{
  let seed = 1234567;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let i = 0; i < 1500; i++) {
    pebble.push({ x: SHEET.left + rnd() * (SHEET.right - SHEET.left), y: SHEET.top + rnd() * (SHEET.bottom - SHEET.top), r: 0.7 + rnd() * 1.7, a: 0.05 + rnd() * 0.13 });
  }
}

function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panel(x, y, w, h) {
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, 'rgba(24,44,72,0.96)');
  g.addColorStop(1, 'rgba(13,27,48,0.96)');
  rr(x, y, w, h, 14);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(150,195,240,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function text(str, x, y, size, color, align = 'left', weight = '700') {
  ctx.font = `${weight} ${size}px "Trebuchet MS","Segoe UI",Verdana,sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function drawSheet() {
  // Arena boards around the sheet.
  const board = ctx.createLinearGradient(0, SHEET.top - 14, 0, SHEET.bottom + 14);
  board.addColorStop(0, '#3a2c1e');
  board.addColorStop(0.5, '#54402a');
  board.addColorStop(1, '#332619');
  rr(SHEET.left - 16, SHEET.top - 14, SHEET.right - SHEET.left + 32, SHEET.bottom - SHEET.top + 28, 18);
  ctx.fillStyle = board;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,214,150,0.28)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Ice.
  const ice = ctx.createLinearGradient(SHEET.left, SHEET.top, SHEET.right, SHEET.bottom);
  ice.addColorStop(0, '#e8f3fb');
  ice.addColorStop(0.45, '#d7e9f6');
  ice.addColorStop(1, '#c3dcee');
  rr(SHEET.left, SHEET.top, SHEET.right - SHEET.left, SHEET.bottom - SHEET.top, 8);
  ctx.fillStyle = ice;
  ctx.fill();
  ctx.save();
  rr(SHEET.left, SHEET.top, SHEET.right - SHEET.left, SHEET.bottom - SHEET.top, 8);
  ctx.clip();
  // Floodlight sheen bands.
  for (let i = 0; i < 3; i++) {
    const gx = SHEET.left + 90 + i * 190;
    const sheen = ctx.createLinearGradient(gx - 70, 0, gx + 70, 0);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.20)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(gx - 70, SHEET.top, 140, SHEET.bottom - SHEET.top);
  }
  for (const p of pebble) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(110,150,190,${p.a})`;
    ctx.fill();
  }
  // Skate scratches.
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 26; i++) {
    const x = SHEET.left + 30 + ((i * 173) % 500);
    const y = SHEET.top + 40 + ((i * 211) % 600);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 26, y + 8, x + 58, y - 4);
    ctx.stroke();
  }

  // House rings: 12ft blue, 8ft white, 4ft crimson, gold button.
  const rings = [
    [SHEET.houseR, '#2563a8'],
    [SHEET.ring8, '#f4f8fc'],
    [SHEET.ring4, '#c22e44'],
    [SHEET.buttonR, '#f2b21b'],
  ];
  for (const [r, color] of rings) {
    ctx.beginPath();
    ctx.arc(SHEET.houseX, SHEET.houseY, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,50,85,0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(SHEET.houseX, SHEET.houseY, 4, 0, Math.PI * 2);
  ctx.fillStyle = '#7a5205';
  ctx.fill();

  // Lines: centre, tee, hog, back, hack.
  ctx.strokeStyle = 'rgba(37,99,168,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(SHEET.centreX, SHEET.top + 4);
  ctx.lineTo(SHEET.centreX, SHEET.bottom - 4);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(37,99,168,0.75)';
  ctx.beginPath();
  ctx.moveTo(SHEET.left + 6, SHEET.teeY);
  ctx.lineTo(SHEET.right - 6, SHEET.teeY);
  ctx.stroke();
  ctx.strokeStyle = '#c22e44';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(SHEET.left + 4, SHEET.hogY);
  ctx.lineTo(SHEET.right - 4, SHEET.hogY);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(194,46,68,0.65)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(SHEET.left + 4, SHEET.backY);
  ctx.lineTo(SHEET.right - 4, SHEET.backY);
  ctx.stroke();
  text('HOG LINE', SHEET.left + 12, SHEET.hogY - 14, 11, 'rgba(160,30,50,0.85)');
  text('BACK LINE', SHEET.left + 12, SHEET.backY + 14, 11, 'rgba(160,30,50,0.7)');
  text('THE HOUSE', SHEET.houseX, SHEET.houseY + SHEET.houseR + 16, 12, 'rgba(30,70,120,0.8)', 'center');

  // Hack: two rubber footholds.
  for (const dx of [-26, 26]) {
    rr(SHEET.centreX + dx - 13, SHEET.hackY + 16, 26, 12, 4);
    ctx.fillStyle = '#22344a';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  text('HACK', SHEET.centreX, SHEET.hackY + 42, 11, 'rgba(30,70,120,0.75)', 'center');
  ctx.restore();
}

function drawTrail() {
  // The brush trail: glossy swept lanes that fade as the ice refreezes.
  for (const t of game.trail) {
    const g = ctx.createRadialGradient(t.x, t.y, 2, t.x, t.y, t.w);
    const tint = t.team === 'gold' ? '255,215,110' : '255,140,155';
    g.addColorStop(0, `rgba(${tint},${0.34 * t.life})`);
    g.addColorStop(0.55, `rgba(255,255,255,${0.30 * t.life})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.beginPath();
    ctx.ellipse(t.x, t.y, t.w, t.w * 0.42, 0, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();
  }
  for (const p of game.particles) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,255,255,${Math.min(0.9, p.life)})`;
    ctx.fill();
  }
}

function drawStone(stone, highlight) {
  const team = TEAMS[stone.team];
  const r = SHEET.stoneR;
  // Shadow.
  ctx.beginPath();
  ctx.ellipse(stone.x + 4, stone.y + 6, r, r * 0.82, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(20,45,75,0.30)';
  ctx.fill();
  // Granite body.
  const g = ctx.createRadialGradient(stone.x - 6, stone.y - 7, 3, stone.x, stone.y, r + 2);
  g.addColorStop(0, '#f2f4f7');
  g.addColorStop(0.55, '#c9d1da');
  g.addColorStop(1, '#7e8b99');
  ctx.beginPath();
  ctx.arc(stone.x, stone.y, r, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(40,60,85,0.55)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Running band.
  ctx.beginPath();
  ctx.arc(stone.x, stone.y, r - 4.5, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(90,110,135,0.55)';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  // Coloured handle: a bar across the top, turning with the stone.
  ctx.save();
  ctx.translate(stone.x, stone.y);
  ctx.rotate(stone.angle);
  const hg = ctx.createLinearGradient(-11, 0, 11, 0);
  hg.addColorStop(0, team.handleDark);
  hg.addColorStop(0.5, team.handle);
  hg.addColorStop(1, team.handleDark);
  rr(-11, -4.5, 22, 9, 4.5);
  ctx.fillStyle = hg;
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 3.4, 0, Math.PI * 2);
  ctx.fillStyle = '#e8edf2';
  ctx.fill();
  ctx.restore();
  if (highlight) {
    ctx.beginPath();
    ctx.arc(stone.x, stone.y, r + 5 + Math.sin(game.time * 5) * 1.5, 0, Math.PI * 2);
    ctx.strokeStyle = team.glow;
    ctx.lineWidth = 3;
    ctx.stroke();
  }
}

function drawSweepers(stone) {
  // Two brush heads working the ice just ahead of the stone, handles angled
  // back toward the sweepers, scrubbing side to side with the sweep effort.
  if (!stone || !stone.inPlay) return;
  const scrub = Math.sin(game.time * 26) * (4 + game.sweep * 7);
  for (const side of [-1, 1]) {
    const bx = stone.x + side * 30 + scrub * side;
    const by = stone.y - SHEET.stoneR - 12;
    ctx.strokeStyle = '#6b4a26';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + side * 34, by + 52);
    ctx.stroke();
    // Mitten on the handle.
    ctx.beginPath();
    ctx.arc(bx + side * 34, by + 52, 8, 0, Math.PI * 2);
    ctx.fillStyle = TEAMS[stone.team].handle;
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // Brush head.
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(side * 0.5);
    rr(-17, -5, 34, 10, 4);
    const bg = ctx.createLinearGradient(-17, 0, 17, 0);
    bg.addColorStop(0, '#8a5a2b');
    bg.addColorStop(0.5, '#c98d45');
    bg.addColorStop(1, '#8a5a2b');
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(60,35,10,0.7)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,240,210,0.8)';
    ctx.lineWidth = 1;
    for (let i = -14; i <= 14; i += 4) {
      ctx.beginPath();
      ctx.moveTo(i, 5);
      ctx.lineTo(i, 10);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawTrajectory() {
  if (game.state !== 'aim') return;
  const sim = simulateThrow(game.stones, 'gold', game.aimAngle, powerToSpeed(game.power), game.curl);
  ctx.save();
  for (let i = 1; i < sim.path.length; i++) {
    const p = sim.path[i];
    const fade = 1 - i / sim.path.length;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(242,178,27,${0.25 + fade * 0.6})`;
    ctx.fill();
  }
  // Predicted finish ring.
  ctx.beginPath();
  ctx.arc(sim.thrown.x, sim.thrown.y, SHEET.stoneR, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(185,126,8,0.85)';
  ctx.lineWidth = 2;
  ctx.setLineDash([5, 5]);
  ctx.stroke();
  ctx.restore();
  // The stone in hand at the hack.
  drawStone({ team: 'gold', x: SHEET.centreX, y: SHEET.hackY, angle: -game.curl * 0.7 }, true);
}

function drawHammerIcon(x, y, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.6);
  ctx.fillStyle = '#8a5a2b';
  rr(-2.5, -2, 5, 20, 2);
  ctx.fill();
  ctx.fillStyle = color;
  rr(-11, -11, 22, 10, 3);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.4)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function drawPips(x, y, team) {
  for (let i = 0; i < STONES_PER_END; i++) {
    ctx.beginPath();
    ctx.arc(x + i * 24, y, 8.5, 0, Math.PI * 2);
    const left = i >= game.thrown[team];
    ctx.fillStyle = left ? TEAMS[team].handle : 'rgba(255,255,255,0.14)';
    ctx.fill();
    ctx.strokeStyle = left ? TEAMS[team].handleDark : 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (left) {
      ctx.beginPath();
      ctx.arc(x + i * 24 - 2.5, y - 2.5, 2.6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fill();
    }
  }
}

function meter(x, y, w, frac, color, label, valueText) {
  text(label, x, y - 13, 12, '#b9d2ec');
  text(valueText, x + w, y - 13, 12, '#ffffff', 'right');
  rr(x, y, w, 13, 6);
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  ctx.fill();
  if (frac > 0) {
    const g = ctx.createLinearGradient(x, y, x + w, y);
    g.addColorStop(0, color);
    g.addColorStop(1, '#ffffff');
    rr(x, y, Math.max(13, w * frac), 13, 6);
    ctx.fillStyle = g;
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.3)';
  ctx.lineWidth = 1;
  rr(x, y, w, 13, 6);
  ctx.stroke();
}

function drawLeftHud() {
  panel(16, 16, 308, 688);
  text('GRANITE & GOLD', 170, 48, 27, '#ffd75e', 'center', '900');
  text('CHAMPIONSHIP CURLING', 170, 74, 13, '#b9d2ec', 'center');
  ctx.strokeStyle = 'rgba(255,215,94,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(44, 92);
  ctx.lineTo(296, 92);
  ctx.stroke();

  const endLabel = game.end > TOTAL_ENDS ? 'EXTRA END' : `END ${game.end} OF ${TOTAL_ENDS}`;
  text(endLabel, 170, 116, 17, '#ffffff', 'center', '900');

  // Score blocks.
  for (const [i, team] of ['gold', 'crimson'].entries()) {
    const y = 140 + i * 86;
    rr(36, y, 268, 74, 12);
    ctx.fillStyle = game.turn === team && (game.state === 'aim' || game.state === 'aiWait' || game.state === 'sliding')
      ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.06)';
    ctx.fill();
    ctx.strokeStyle = TEAMS[team].handle;
    ctx.lineWidth = 2;
    ctx.stroke();
    text(TEAMS[team].name, 52, y + 22, 17, TEAMS[team].glow, 'left', '900');
    text(team === 'gold' ? 'YOU' : 'SKIP VARGA', 52, y + 44, 11, '#b9d2ec');
    text(String(game.scores[team]), 288, y + 37, 44, '#ffffff', 'right', '900');
    if (game.hammer === team) {
      drawHammerIcon(196, y + 24, TEAMS[team].handle);
      text('HAMMER', 212, y + 24, 11, TEAMS[team].glow);
    }
  }
  text('STONES LEFT', 36, 330, 12, '#b9d2ec');
  text('GOLD', 36, 356, 12, TEAMS.gold.glow);
  drawPips(108, 356, 'gold');
  text('CRIMSON', 36, 384, 12, TEAMS.crimson.glow);
  drawPips(108, 384, 'crimson');

  const lying = lyingShot(game.stones);
  rr(36, 406, 268, 44, 10);
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fill();
  if (lying) {
    text(`LYING: ${TEAMS[lying.team].name} ${lying.points}`, 170, 428, 16, TEAMS[lying.team].glow, 'center', '900');
  } else {
    text('HOUSE EMPTY — DRAW IN!', 170, 428, 15, '#dbeafe', 'center', '900');
  }

  if (game.state === 'aim') {
    const weight = game.power < 0.24 ? 'GUARD' : game.power > 0.72 ? 'TAKEOUT' : 'DRAW';
    meter(36, 492, 268, game.power, '#f2b21b', 'WEIGHT (wheel / W-S)', weight);
    // Curl meter is centred: fill from the middle toward the chosen side.
    text('CURL (A / D)', 36, 530, 12, '#b9d2ec');
    text(game.curl === 0 ? 'STRAIGHT' : game.curl > 0 ? `IN-TURN ${Math.round(game.curl * 100)}%` : `OUT-TURN ${Math.round(-game.curl * 100)}%`, 304, 530, 12, '#ffffff', 'right');
    rr(36, 542, 268, 13, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.13)';
    ctx.fill();
    const mid = 36 + 134;
    rr(Math.min(mid, mid + game.curl * 130), 542, Math.max(8, Math.abs(game.curl) * 130), 13, 6);
    ctx.fillStyle = '#7cc4ff';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(mid - 1, 540, 2, 17);
    text('Mouse aims · click / Space delivers', 170, 582, 13, '#ffffff', 'center');
    text('Then hold + scrub to SWEEP', 170, 604, 13, '#ffd75e', 'center');
  } else if (game.state === 'sliding') {
    meter(36, 492, 268, game.sweep, '#7cc4ff', 'SWEEPING', game.sweep > 0.18 ? 'BRUSHES DOWN!' : 'HOLD + SCRUB');
    text(game.delivered && game.delivered.team === 'gold'
      ? 'Sweeping cuts friction and holds the line.'
      : 'Varga’s sweepers are working…', 170, 548, 13, '#dbeafe', 'center');
  } else if (game.state === 'aiWait') {
    text('Skip Varga is reading the house…', 170, 500, 15, '#ffb3bd', 'center');
  }
  text('R restart · M mute · arrows fine-aim', 170, 676, 12, 'rgba(185,210,236,0.75)', 'center');
}

function drawRightHud() {
  panel(956, 16, 308, 688);
  text('SCOREBOARD', 1110, 48, 19, '#ffffff', 'center', '900');
  // Table header.
  const cols = [986, 1046, 1118, 1190];
  text('END', cols[0], 82, 12, '#b9d2ec', 'center');
  text('GOLD', cols[1] + 18, 82, 12, TEAMS.gold.glow, 'center');
  text('CRIMSON', cols[2] + 18, 82, 12, TEAMS.crimson.glow, 'center');
  text('HAMMER', cols[3] + 18, 82, 12, '#b9d2ec', 'center');
  const rows = Math.max(TOTAL_ENDS, game.endScores.length);
  for (let i = 0; i < rows; i++) {
    const y = 108 + i * 34;
    const isCurrent = i === game.end - 1 && game.state !== 'gameOver';
    rr(976, y - 14, 268, 29, 8);
    ctx.fillStyle = isCurrent ? 'rgba(255,215,94,0.16)' : 'rgba(255,255,255,0.05)';
    ctx.fill();
    text(i >= TOTAL_ENDS ? 'X' : String(i + 1), cols[0], y, 14, '#ffffff', 'center');
    const row = game.endScores[i];
    text(row ? String(row.gold) : '–', cols[1] + 18, y, 15, '#ffffff', 'center');
    text(row ? String(row.crimson) : '–', cols[2] + 18, y, 15, '#ffffff', 'center');
    if (isCurrent) drawHammerIcon(cols[3] + 18, y - 2, TEAMS[game.hammer].handle);
  }
  const totalY = 108 + rows * 34 + 8;
  text('TOTAL', cols[0], totalY, 13, '#b9d2ec', 'center', '900');
  text(String(game.scores.gold), cols[1] + 18, totalY, 20, TEAMS.gold.glow, 'center', '900');
  text(String(game.scores.crimson), cols[2] + 18, totalY, 20, TEAMS.crimson.glow, 'center', '900');

  text('SHOT CALLS', 1110, totalY + 44, 15, '#ffffff', 'center', '900');
  game.log.slice(0, 5).forEach((line, i) => {
    wrapText(line, 982, totalY + 72 + i * 40, 256, 13, i === 0 ? '#ffffff' : 'rgba(219,234,254,0.72)');
  });

  // Buttons.
  addButton(976, 612, 124, 40, isMuted() ? 'SOUND OFF' : 'SOUND ON', () => toggleMute());
  addButton(1116, 612, 128, 40, 'RESTART', () => { resetMatch(); });
  text('4 ends · 6 stones each · hammer passes', 1110, 676, 12, 'rgba(185,210,236,0.75)', 'center');
}

function wrapText(str, x, y, maxWidth, size, color) {
  ctx.font = `600 ${size}px "Trebuchet MS","Segoe UI",Verdana,sans-serif`;
  const words = str.split(' ');
  let line = '';
  let ly = y;
  for (const word of words) {
    if (ctx.measureText(line + word).width > maxWidth && line) {
      text(line.trim(), x, ly, size, color, 'left', '600');
      line = '';
      ly += size + 3;
    }
    line += word + ' ';
  }
  if (line.trim()) text(line.trim(), x, ly, size, color, 'left', '600');
}

function addButton(x, y, w, h, label, action) {
  buttons.push({ x, y, w, h, action });
  const hover = mouse.x >= x && mouse.x <= x + w && mouse.y >= y && mouse.y <= y + h;
  rr(x, y, w, h, 10);
  ctx.fillStyle = hover ? '#f2b21b' : 'rgba(255,255,255,0.12)';
  ctx.fill();
  ctx.strokeStyle = hover ? '#ffd75e' : 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  text(label, x + w / 2, y + h / 2, 14, hover ? '#3a2a05' : '#ffffff', 'center', '900');
}

function drawBanner() {
  if (!game.message || game.time > game.messageUntil) return;
  ctx.font = '800 19px "Trebuchet MS","Segoe UI",Verdana,sans-serif';
  const w = Math.min(540, ctx.measureText(game.message).width + 44);
  rr(SHEET.centreX - w / 2, 592, w, 42, 21);
  ctx.fillStyle = 'rgba(10,24,44,0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,215,94,0.65)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  text(game.message, SHEET.centreX, 613, 17, '#ffffff', 'center', '800');
}

function overlayBox(w, h) {
  ctx.fillStyle = 'rgba(6,14,28,0.55)';
  ctx.fillRect(0, 0, W, H);
  const x = W / 2 - w / 2;
  const y = H / 2 - h / 2;
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, 'rgba(28,52,86,0.98)');
  g.addColorStop(1, 'rgba(14,30,54,0.98)');
  rr(x, y, w, h, 20);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = '#f2b21b';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  return { x, y };
}

function drawTitle() {
  const { y } = overlayBox(640, 470);
  text('GRANITE & GOLD', W / 2, y + 62, 46, '#ffd75e', 'center', '900');
  text('CHAMPIONSHIP CURLING', W / 2, y + 104, 19, '#b9d2ec', 'center', '800');
  const lines = [
    'Four ends against Skip Varga. Six stones a side,',
    'hammer to the team that did not score.',
    '',
    'MOUSE aim · WHEEL / W-S weight · A-D curl',
    'CLICK or SPACE deliver · HOLD + SCRUB to sweep',
    'Draw, guard, freeze, take out — closest stone scores.',
  ];
  lines.forEach((line, i) => text(line, W / 2, y + 152 + i * 30, 17, '#eaf2fb', 'center', '600'));
  addButton(W / 2 - 130, y + 356, 260, 56, 'TAKE THE ICE', () => { unlockAudio(); resetMatch(); });
  text('or press Enter', W / 2, y + 434, 13, 'rgba(185,210,236,0.8)', 'center');
}

function drawEndScore() {
  const r = game.endResult;
  const { y } = overlayBox(560, 330);
  text(`END ${game.end > TOTAL_ENDS ? 'EXTRA' : game.end} COMPLETE`, W / 2, y + 52, 30, '#ffffff', 'center', '900');
  if (r && r.team) {
    text(`${TEAMS[r.team].name} SCORES ${r.points}`, W / 2, y + 102, 34, TEAMS[r.team].glow, 'center', '900');
  } else {
    text('BLANK END', W / 2, y + 102, 34, '#dbeafe', 'center', '900');
  }
  text(`GOLD ${game.scores.gold} — ${game.scores.crimson} CRIMSON`, W / 2, y + 152, 24, '#ffffff', 'center', '900');
  drawHammerIcon(W / 2 - 196, y + 192, TEAMS[game.hammer].handle);
  text(`Hammer: ${TEAMS[game.hammer].name} throws last next end`, W / 2 + 16, y + 196, 16, '#dbeafe', 'center');
  addButton(W / 2 - 130, y + 232, 260, 54, game.end >= TOTAL_ENDS ? 'EXTRA END' : `END ${game.end + 1}`, () => nextEnd());
}

function drawGameOver() {
  const won = game.winner === 'gold';
  const { y } = overlayBox(600, 380);
  text(won ? 'CHAMPION!' : 'VARGA TAKES IT', W / 2, y + 66, 44, won ? '#ffd75e' : '#ff7a8c', 'center', '900');
  text(won ? 'Gold lifts the Granite & Gold trophy.' : 'Crimson wins — the rematch is yours to call.', W / 2, y + 116, 18, '#eaf2fb', 'center', '600');
  text(`GOLD ${game.scores.gold} — ${game.scores.crimson} CRIMSON`, W / 2, y + 172, 32, '#ffffff', 'center', '900');
  const perEnd = game.endScores.map((r, i) => `E${i + 1} ${r.gold}-${r.crimson}`).join('   ');
  text(perEnd, W / 2, y + 216, 16, '#b9d2ec', 'center');
  addButton(W / 2 - 130, y + 258, 260, 56, 'PLAY AGAIN', () => resetMatch());
  text('or press R', W / 2, y + 342, 13, 'rgba(185,210,236,0.8)', 'center');
}

function render() {
  buttons.length = 0;
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#10233e');
  bg.addColorStop(1, '#081426');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // Crowd sparkle in the dark arena margins.
  for (let i = 0; i < 70; i++) {
    const x = (i * 197) % W;
    const y = (i * 89) % H;
    if (x > 330 && x < 950) continue;
    ctx.beginPath();
    ctx.arc(x, y, 1.4, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(180,215,255,${0.10 + 0.10 * Math.sin(game.time * 2 + i)})`;
    ctx.fill();
  }
  drawSheet();
  drawTrail();
  drawTrajectory();
  const counting = game.state === 'endScore' && game.endResult ? game.endResult.counting : [];
  for (const stone of game.stones) {
    if (stone.inPlay) drawStone(stone, counting.includes(stone));
  }
  if (game.state === 'sliding' && game.sweeping) drawSweepers(game.delivered);
  drawLeftHud();
  drawRightHud();
  drawBanner();
  if (game.state === 'title') drawTitle();
  if (game.state === 'endScore') drawEndScore();
  if (game.state === 'gameOver') drawGameOver();
}

// ------------------------------------------------------------------ input

function canvasPos(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (W / rect.width),
    y: (event.clientY - rect.top) * (H / rect.height),
  };
}

canvas.addEventListener('mousemove', (event) => {
  const p = canvasPos(event);
  const moved = Math.hypot(p.x - mouse.x, p.y - mouse.y);
  mouse.scrub = Math.min(1, mouse.scrub + moved / 260);
  mouse.x = p.x;
  mouse.y = p.y;
  if (game.state === 'aim' && p.x > SHEET.left - 40 && p.x < SHEET.right + 40) {
    const angle = Math.atan2(p.x - SHEET.centreX, SHEET.hackY - Math.min(p.y, SHEET.hackY - 60));
    game.aimAngle = Math.max(-0.17, Math.min(0.17, angle));
  }
});

canvas.addEventListener('mousedown', (event) => {
  unlockAudio();
  const p = canvasPos(event);
  mouse.x = p.x;
  mouse.y = p.y;
  mouse.down = true;
  for (const b of [...buttons].reverse()) {
    if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
      b.action();
      return;
    }
  }
  if (game.state === 'aim') playerDeliver();
});

window.addEventListener('mouseup', () => {
  mouse.down = false;
});

canvas.addEventListener('wheel', (event) => {
  if (game.state !== 'aim') return;
  event.preventDefault();
  game.power = Math.max(0, Math.min(1, game.power - Math.sign(event.deltaY) * 0.03));
  tickSound();
}, { passive: false });

window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) event.preventDefault();
  if (event.repeat) return;
  keys.add(key);
  unlockAudio();
  if (key === 'enter' && game.state === 'title') resetMatch();
  else if (key === ' ' && game.state === 'aim') playerDeliver();
  else if (key === 'enter' && game.state === 'endScore') nextEnd();
  else if (key === 'r') resetMatch();
  else if (key === 'm') toggleMute();
});

window.addEventListener('keyup', (event) => {
  keys.delete(event.key.toLowerCase());
});

// ------------------------------------------------------- screenshot poses
// Each scene is a real mid-match position rendered by the code above; only
// the clock is held so the frame is stable for the camera.

function poseStone(team, x, y, angle) {
  const s = makeStone(team, x, y);
  s.angle = angle;
  game.stones.push(s);
  return s;
}

function poseBase() {
  game.end = 2;
  game.hammer = 'gold';
  game.scores = { gold: 3, crimson: 2 };
  game.endScores = [{ gold: 2, crimson: 0 }];
  game.turn = 'gold';
  game.log = [
    'Varga freezes onto your stone.',
    'Gold lying 2 — 41px from the button.',
    'Granite on granite — big hit!',
    'End 2 — hammer with GOLD.',
  ];
  game.message = '';
  game.messageUntil = 0;
}

function poseScene(name) {
  poseBase();
  if (name === 'aim') {
    poseStone('gold', 622, 196, 0.4);
    poseStone('crimson', 668, 150, 2.2);
    poseStone('gold', 590, 132, 1.1);
    poseStone('crimson', 636, 300, 0.9); // guard
    poseStone('crimson', 706, 214, 2.8);
    game.thrown = { gold: 3, crimson: 3 };
    game.state = 'aim';
    game.aimAngle = -0.028;
    game.power = 0.40;
    game.curl = 0.62;
    game.message = 'End 2 — draw around the guard, hammer is yours.';
    game.messageUntil = 999;
  } else if (name === 'sweep') {
    poseStone('gold', 618, 168, 0.3);
    poseStone('crimson', 672, 206, 2.4);
    poseStone('crimson', 584, 118, 1.4);
    poseStone('gold', 700, 128, 2.9);
    const moving = poseStone('gold', 646, 402, 0.8);
    moving.moving = true;
    moving.vy = -120;
    moving.spin = 0.6;
    game.delivered = moving;
    game.thrown = { gold: 4, crimson: 3 };
    game.state = 'sliding';
    game.sweep = 0.92;
    game.sweeping = true;
    // Brush trail swept down the sheet behind the stone.
    for (let i = 0; i < 46; i++) {
      const t = i / 45;
      game.trail.push({
        x: 640 + Math.sin(t * 2.4) * 14 + t * 8,
        y: 612 - t * 232,
        w: 34 + t * 16,
        life: 0.35 + t * 0.65,
        team: 'gold',
      });
    }
    game.message = 'Sweep! Brushes down — carrying it to the button.';
    game.messageUntil = 999;
  } else if (name === 'score') {
    const a = poseStone('gold', 632, 170, 0.5);
    const b = poseStone('gold', 664, 204, 1.8);
    poseStone('crimson', 596, 214, 2.6);
    poseStone('crimson', 700, 150, 0.2);
    poseStone('gold', 640, 292, 1.0);
    poseStone('crimson', 560, 160, 3.0);
    game.thrown = { gold: 6, crimson: 6 };
    game.endResult = { team: 'gold', points: 2, counting: [a, b] };
    game.scores = { gold: 5, crimson: 2 };
    game.endScores = [{ gold: 2, crimson: 0 }, { gold: 2, crimson: 0 }];
    game.hammer = 'crimson';
    game.state = 'endScore';
  } else if (name === 'hammer') {
    game.end = 4;
    game.hammer = 'gold';
    game.scores = { gold: 5, crimson: 5 };
    game.endScores = [{ gold: 2, crimson: 0 }, { gold: 0, crimson: 3 }, { gold: 3, crimson: 0 }];
    poseStone('crimson', 638, 182, 0.7);
    poseStone('gold', 676, 156, 2.1);
    poseStone('crimson', 600, 140, 1.3);
    poseStone('gold', 612, 222, 2.7);
    poseStone('crimson', 648, 306, 0.4);
    poseStone('gold', 716, 206, 1.9);
    poseStone('crimson', 556, 196, 2.4);
    game.thrown = { gold: 5, crimson: 6 };
    game.state = 'aim';
    game.aimAngle = 0.012;
    game.power = 0.78;
    game.curl = -0.45;
    game.log = [
      'Last stone of the match — hammer in hand.',
      'CRIMSON lying 1. Take it out to win.',
      'Varga guards the house.',
    ];
    game.message = 'Final end, tied 5–5 — your hammer stone decides it.';
    game.messageUntil = 999;
  } else {
    game.demo = false;
    game.state = 'title';
    poseStone('gold', 622, 196, 0.4);
    poseStone('crimson', 668, 150, 2.2);
  }
}

// ------------------------------------------------------------------- loop

if (shotScene) poseScene(shotScene);
else {
  // A dressed house behind the title screen.
  poseStone('gold', 622, 196, 0.4);
  poseStone('crimson', 668, 150, 2.2);
  poseStone('gold', 590, 132, 1.1);
  poseStone('crimson', 636, 300, 0.9);
  game.hammer = 'crimson';
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
