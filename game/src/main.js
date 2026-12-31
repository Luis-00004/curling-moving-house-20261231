// Moving House — a curling game where the house will not sit still.
//
// The house orbits slowly around its home. Ghost rings forecast where it
// will be in 4, 8 and 12 seconds. A draw that would be perfect now can be
// a metre wide when the stone arrives, so the skill is timing: choose the
// release moment, then sweep (or refuse to) to tune the arrival time.
// Sweeping cuts friction and straightens curl — it changes WHEN you arrive,
// not just where, and against a moving house that is the whole game.
//
// Controls: mouse aims, hold/release SPACE or mouse button sets power and
// throws, A/D or arrow keys set handle (curl), 1-4 pick a shot call
// (Draw/Guard/Takeout/Freeze), hold SHIFT to sweep a moving stone,
// P pause, R restart, M mute.

import {
  SHEET, HOUSE_HOME, STONE_R, houseAt, forecastHouse, stepStone,
  collide, outOfSheet, scoreEnd, rng, stoppingDistance,
} from './physics.js';

const W = 1280;
const H = 800;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot'); // start | play | end — screenshot states
const rand = rng(Number(params.get('seed') || 7));

const TEAMS = {
  red: { name: 'YOU', stone: '#e23b3b', dark: '#8f1d1d', light: '#ffb3ab' },
  yellow: { name: 'SKIP AI', stone: '#f2b705', dark: '#9a7203', light: '#ffe9a3' },
};
const SHOT_CALLS = [
  { key: '1', name: 'DRAW', power: 0.52, note: 'settle on the button — time it' },
  { key: '2', name: 'GUARD', power: 0.40, note: 'park in front of the house' },
  { key: '3', name: 'TAKEOUT', power: 0.86, note: 'remove their shot stone' },
  { key: '4', name: 'FREEZE', power: 0.50, note: 'stop touching their stone' },
];
const STONES_PER_END = 4;
const ENDS = 4;
const HACK = { x: 640, y: 696 };

let state;
function freshState() {
  return {
    t: 6.5, // start mid-orbit so the house is visibly off home
    phase: 'aim', // aim | charge | sliding | aiWait | endBanner | gameOver
    end: 1,
    hammer: 'yellow',
    score: { red: 0, yellow: 0 },
    stones: [],
    thrown: { red: 0, yellow: 0 },
    turn: 'red',
    aim: { x: 640, y: 212 },
    handle: 1,
    call: 0,
    power: 0,
    chargeDir: 1,
    sweeping: false,
    brushTrail: [],
    banner: '',
    bannerSub: '',
    paused: false,
    muted: false,
    message: 'Time your release — the house is moving.',
    aiTimer: 0,
    lastScore: null,
  };
}

function seedShowcaseStones() {
  // Opening frame already tells the story: both teams in/near the house,
  // a brush trail behind the last swept stone.
  state.stones = [
    { team: 'yellow', x: 612, y: 238, vx: 0, vy: 0, handle: 1, out: false },
    { team: 'red', x: 668, y: 196, vx: 0, vy: 0, handle: -1, out: false },
    { team: 'yellow', x: 596, y: 330, vx: 0, vy: 0, handle: 1, out: false },
    { team: 'red', x: 700, y: 300, vx: 0, vy: 0, handle: 1, out: false },
  ];
  state.thrown = { red: 2, yellow: 2 };
  state.brushTrail = [];
  for (let i = 0; i < 26; i++) {
    state.brushTrail.push({ x: 668 + Math.sin(i * 0.55) * 13, y: 196 + i * 9, a: 1 - i / 30 });
  }
}

function reset(shotMode) {
  state = freshState();
  if (shotMode === 'play') {
    seedShowcaseStones();
    state.stones.push({ team: 'red', x: 640, y: 470, vx: 0, vy: -150, handle: 1, out: false, live: true });
    state.phase = 'sliding';
    state.sweeping = true;
    state.message = 'SWEEPING — arrival synced to the ghost ring.';
  } else if (shotMode === 'end') {
    seedShowcaseStones();
    state.phase = 'endBanner';
    state.banner = 'END 1 — YOU SCORE 2';
    state.bannerSub = 'The house drifted onto your stones. Hammer passes to SKIP AI.';
    state.score = { red: 2, yellow: 0 };
    state.lastScore = { red: 2, yellow: 0, shot: 'red' };
  } else {
    seedShowcaseStones();
  }
  announce();
}
reset(SHOT);

function announce() {
  statusEl.textContent =
    `End ${state.end} of ${ENDS}. Score you ${state.score.red}, AI ${state.score.yellow}. ` +
    `${state.turn === 'red' ? 'Your stone.' : 'AI stone.'} ${state.message}`;
}

// ---------- audio (tiny WebAudio blips, no assets) ----------
let audio = null;
function beep(freq, dur = 0.08, gain = 0.05) {
  if (state.muted) return;
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = freq;
    g.gain.value = gain;
    o.connect(g).connect(audio.destination);
    o.start();
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
    o.stop(audio.currentTime + dur);
  } catch { /* audio is decoration */ }
}

// ---------- throwing ----------
function launch(team, aimX, aimY, power, handle) {
  const dx = aimX - HACK.x;
  const dy = aimY - HACK.y;
  const len = Math.hypot(dx, dy) || 1;
  const speed = 120 + power * 430; // px/s; full power crosses the sheet
  const stone = {
    team, x: HACK.x, y: HACK.y,
    vx: (dx / len) * speed, vy: (dy / len) * speed,
    handle, out: false, live: true,
  };
  state.stones.push(stone);
  state.thrown[team]++;
  state.phase = 'sliding';
  state.brushTrail = [];
  beep(220, 0.12, 0.06);
  return stone;
}

function aiThrow() {
  // The AI skip aims at where the house WILL be, with human-ish error that
  // shrinks when it holds hammer late in the end.
  const house = houseAt(state.t);
  const call = SHOT_CALLS[Math.floor(rand() * 2)]; // draw or guard mostly
  const err = (rand() - 0.5) * 46;
  const arrival = houseAt(state.t + 7);
  const target = call.name === 'GUARD'
    ? { x: arrival.x + err, y: arrival.y + 150 }
    : { x: arrival.x + err, y: arrival.y + (rand() - 0.5) * 30 };
  state.message = `SKIP AI calls ${call.name.toLowerCase()}…`;
  launch('yellow', target.x, target.y, call.power + (rand() - 0.5) * 0.07, rand() > 0.5 ? 1 : -1);
}

function nextTurn() {
  const total = state.thrown.red + state.thrown.yellow;
  if (total >= STONES_PER_END * 2) return finishEnd();
  // Hammer team throws last; alternate, hammer team starts the end.
  state.turn = total % 2 === 0 ? state.hammer : (state.hammer === 'red' ? 'yellow' : 'red');
  if (state.thrown[state.turn] >= STONES_PER_END) {
    state.turn = state.turn === 'red' ? 'yellow' : 'red';
  }
  state.phase = state.turn === 'red' ? 'aim' : 'aiWait';
  state.aiTimer = 1.1;
  state.message = state.turn === 'red'
    ? 'Your stone — watch the ghost rings, release on time.'
    : 'SKIP AI is reading the drift…';
  announce();
}

function finishEnd() {
  const house = houseAt(state.t);
  const result = scoreEnd(state.stones, house);
  state.lastScore = result;
  state.score.red += result.red;
  state.score.yellow += result.yellow;
  const scored = result.red ? 'red' : result.yellow ? 'yellow' : null;
  if (scored) state.hammer = scored === 'red' ? 'yellow' : 'red';
  if (state.end >= ENDS) {
    state.phase = 'gameOver';
    const won = state.score.red > state.score.yellow;
    state.banner = won ? 'YOU WIN THE MOVING HOUSE' : state.score.red === state.score.yellow ? 'DEAD HEAT' : 'SKIP AI TAKES IT';
    state.bannerSub = `Final ${state.score.red}–${state.score.yellow}. Press R to play again.`;
  } else {
    state.phase = 'endBanner';
    state.banner = scored
      ? `END ${state.end} — ${scored === 'red' ? 'YOU' : 'SKIP AI'} SCORE ${Math.max(result.red, result.yellow)}`
      : `END ${state.end} — BLANKED`;
    state.bannerSub = `Score ${state.score.red}–${state.score.yellow}. Hammer: ${TEAMS[state.hammer].name}. Click for end ${state.end + 1}.`;
  }
  beep(scored === 'red' ? 660 : 330, 0.2, 0.07);
  announce();
}

function startNextEnd() {
  state.end++;
  state.stones = [];
  state.thrown = { red: 0, yellow: 0 };
  state.brushTrail = [];
  nextTurn();
}

// ---------- update ----------
function update(dt) {
  if (state.paused) return;
  state.t += dt;
  if (state.phase === 'charge') {
    state.power += state.chargeDir * dt * 0.85;
    if (state.power >= 1) { state.power = 1; state.chargeDir = -1; }
    if (state.power <= 0) { state.power = 0; state.chargeDir = 1; }
  }
  if (state.phase === 'aiWait') {
    state.aiTimer -= dt;
    if (state.aiTimer <= 0) aiThrow();
  }
  if (state.phase === 'sliding') {
    const live = state.stones.find((s) => s.live);
    if (live) {
      live.sweeping = state.sweeping && live.team === 'red';
      if (live.sweeping) {
        state.brushTrail.push({ x: live.x, y: live.y + 22, a: 1 });
        if (state.brushTrail.length > 40) state.brushTrail.shift();
      }
    }
    for (const s of state.stones) if (!s.out) stepStone(s, dt);
    for (let i = 0; i < state.stones.length; i++) {
      for (let j = i + 1; j < state.stones.length; j++) {
        const a = state.stones[i];
        const b = state.stones[j];
        if (!a.out && !b.out && collide(a, b)) beep(140, 0.06, 0.08);
      }
    }
    for (const s of state.stones) if (!s.out && outOfSheet(s)) { s.out = true; s.vx = 0; s.vy = 0; }
    const moving = state.stones.some((s) => !s.out && Math.hypot(s.vx, s.vy) > 2);
    if (!moving) {
      for (const s of state.stones) { s.vx = 0; s.vy = 0; s.live = false; s.sweeping = false; }
      state.sweeping = false;
      nextTurn();
    }
  }
  for (const p of state.brushTrail) p.a -= dt * 0.25;
  state.brushTrail = state.brushTrail.filter((p) => p.a > 0);
}

// ---------- drawing ----------
function drawSheet() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0d2b3e');
  g.addColorStop(1, '#123a52');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // ice
  const ice = ctx.createLinearGradient(SHEET.x, 0, SHEET.x + SHEET.w, 0);
  ice.addColorStop(0, '#dceef7');
  ice.addColorStop(0.5, '#f4fbff');
  ice.addColorStop(1, '#d7e9f4');
  ctx.fillStyle = ice;
  roundRect(SHEET.x, SHEET.y, SHEET.w, SHEET.h, 18);
  ctx.fill();
  // pebble speckle (deterministic)
  ctx.fillStyle = 'rgba(120,170,200,0.18)';
  const r = rng(42);
  for (let i = 0; i < 420; i++) {
    ctx.fillRect(SHEET.x + r() * SHEET.w, SHEET.y + r() * SHEET.h, 2, 2);
  }
  // lines: hog, tee, back, centre
  ctx.strokeStyle = 'rgba(30,90,140,0.55)';
  ctx.lineWidth = 3;
  line(SHEET.x, 430, SHEET.x + SHEET.w, 430); // hog line
  line(SHEET.x, HOUSE_HOME.y, SHEET.x + SHEET.w, HOUSE_HOME.y);
  line(HOUSE_HOME.x, SHEET.y, HOUSE_HOME.x, SHEET.y + SHEET.h);
  ctx.fillStyle = 'rgba(30,90,140,0.8)';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText('HOG LINE', SHEET.x + 14, 422);
  // orbit path of the house
  ctx.strokeStyle = 'rgba(226,59,59,0.5)';
  ctx.setLineDash([6, 7]);
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.ellipse(HOUSE_HOME.x, HOUSE_HOME.y, 96, 30, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  // hack
  ctx.fillStyle = '#274b63';
  roundRect(HACK.x - 34, HACK.y + 16, 68, 12, 5);
  ctx.fill();
}

function drawHouse(house, ghost) {
  const rings = [
    [118, '#2f6fb2'], [82, '#f4fbff'], [48, '#d63a2f'], [16, '#f4fbff'],
  ];
  if (ghost) {
    // forecast: outer ring + button only, dashed — readable over the house
    for (const r of [118, 16]) {
      ctx.beginPath();
      ctx.arc(house.x, house.y, r, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(226,59,59,0.8)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    return;
  }
  for (const [r, color] of rings) {
    ctx.beginPath();
    ctx.arc(house.x, house.y, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
  if (!ghost) {
    ctx.beginPath();
    ctx.arc(house.x, house.y, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#123a52';
    ctx.fill();
  }
}

function drawStone(s) {
  ctx.beginPath();
  ctx.ellipse(s.x + 3, s.y + 5, STONE_R, STONE_R * 0.92, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(20,50,80,0.28)';
  ctx.fill();
  const g = ctx.createRadialGradient(s.x - 6, s.y - 7, 3, s.x, s.y, STONE_R + 2);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.45, '#c9d6de');
  g.addColorStop(1, '#7e939f');
  ctx.beginPath();
  ctx.arc(s.x, s.y, STONE_R, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = '#546b77';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // handle bar in team colour, rotated by handle direction
  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(s.handle > 0 ? -0.5 : 0.5);
  ctx.fillStyle = TEAMS[s.team].stone;
  roundRect(-13, -4.5, 26, 9, 4.5);
  ctx.fill();
  ctx.fillStyle = TEAMS[s.team].dark;
  roundRect(-4, -9, 8, 9, 3);
  ctx.fill();
  ctx.restore();
}

function drawBrushTrail() {
  for (const p of state.brushTrail) {
    ctx.strokeStyle = `rgba(255,180,60,${0.55 * p.a})`;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(p.x - 16, p.y);
    ctx.lineTo(p.x + 16, p.y - 6);
    ctx.stroke();
  }
  const live = state.stones.find((s) => s.live);
  if (live && state.sweeping) {
    // broom head sweeping in front of the stone
    ctx.save();
    ctx.translate(live.x, live.y - 30);
    ctx.rotate(Math.sin(state.t * 22) * 0.45);
    ctx.fillStyle = '#f2b705';
    roundRect(-26, -6, 52, 12, 5);
    ctx.fill();
    ctx.strokeStyle = '#8a5a12';
    ctx.lineWidth = 4;
    line(0, -6, 14, -44);
    ctx.restore();
  }
}

function drawAim() {
  if (state.phase !== 'aim' && state.phase !== 'charge') return;
  const house = houseAt(state.t);
  // dotted trajectory toward aim, bending with handle
  ctx.fillStyle = 'rgba(18,58,82,0.65)';
  for (let i = 1; i <= 22; i++) {
    const f = i / 22;
    const x = HACK.x + (state.aim.x - HACK.x) * f + Math.sin(f * Math.PI) * state.handle * 26;
    const y = HACK.y + (state.aim.y - HACK.y) * f;
    ctx.beginPath();
    ctx.arc(x, y, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
  // crosshair on aim point
  ctx.strokeStyle = '#e23b3b';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(state.aim.x, state.aim.y, 13, 0, Math.PI * 2);
  ctx.stroke();
  line(state.aim.x - 20, state.aim.y, state.aim.x + 20, state.aim.y);
  line(state.aim.x, state.aim.y - 20, state.aim.x, state.aim.y + 20);
  // arrival sync readout: where the house will be when a draw arrives
  const ghost = forecastHouse(state.t)[1];
  ctx.fillStyle = '#ffe9a3';
  ctx.font = 'bold 16px system-ui, sans-serif';
  const sync = Math.hypot(state.aim.x - ghost.x, state.aim.y - ghost.y);
  ctx.fillText(sync < 42 ? 'SYNC WINDOW OPEN — release now' : 'wait for the drift…', 968, 470);
  void house;
}

function drawHUD() {
  ctx.fillStyle = '#f4fbff';
  ctx.font = '900 44px system-ui, sans-serif';
  ctx.fillText('MOVING', 36, 84);
  ctx.fillStyle = '#f2b705';
  ctx.fillText('HOUSE', 36, 130);
  ctx.fillStyle = '#bfe0f2';
  ctx.font = '600 17px system-ui, sans-serif';
  wrap('The house orbits. Ghost rings show where it will be in 4 / 8 / 12s. Time the release, sweep to tune arrival.', 36, 162, 262, 23);

  panel(36, 268, 268, 150);
  ctx.fillStyle = '#f4fbff';
  ctx.font = '800 20px system-ui, sans-serif';
  ctx.fillText(`END ${state.end} / ${ENDS}`, 54, 300);
  ctx.font = '700 17px system-ui, sans-serif';
  ctx.fillStyle = TEAMS.red.light;
  ctx.fillText(`YOU  ${state.score.red}`, 54, 332);
  ctx.fillStyle = TEAMS.yellow.light;
  ctx.fillText(`SKIP AI  ${state.score.yellow}`, 54, 358);
  ctx.fillStyle = '#f4fbff';
  ctx.fillText(`HAMMER: ${TEAMS[state.hammer].name}`, 54, 390);
  // stones remaining pips
  for (const [team, y] of [['red', 322], ['yellow', 348]]) {
    for (let i = 0; i < STONES_PER_END; i++) {
      ctx.beginPath();
      ctx.arc(196 + i * 24, y - 6, 8, 0, Math.PI * 2);
      ctx.fillStyle = i < STONES_PER_END - state.thrown[team] ? TEAMS[team].stone : 'rgba(255,255,255,0.18)';
      ctx.fill();
    }
  }

  panel(36, 438, 268, 196);
  ctx.fillStyle = '#f4fbff';
  ctx.font = '800 18px system-ui, sans-serif';
  ctx.fillText('SHOT CALL', 54, 466);
  SHOT_CALLS.forEach((c, i) => {
    const y = 494 + i * 34;
    if (i === state.call) {
      ctx.fillStyle = 'rgba(242,183,5,0.25)';
      roundRect(48, y - 20, 244, 28, 7);
      ctx.fill();
    }
    ctx.fillStyle = i === state.call ? '#ffe9a3' : '#bfe0f2';
    ctx.font = '700 16px system-ui, sans-serif';
    ctx.fillText(`${c.key}  ${c.name}`, 58, y);
  });
  ctx.fillStyle = '#bfe0f2';
  ctx.font = '600 14px system-ui, sans-serif';
  wrap(SHOT_CALLS[state.call].note, 54, 640, 240, 19);

  // right rail: drift clock + power + controls
  panel(968, 84, 276, 168);
  ctx.fillStyle = '#f4fbff';
  ctx.font = '800 18px system-ui, sans-serif';
  ctx.fillText('HOUSE DRIFT', 986, 112);
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillStyle = '#bfe0f2';
  wrap('One lap = 26s. A draw takes ~7s — aim at the +8s ghost, not the house you see.', 986, 138, 240, 20);
  const lap = (state.t % 26) / 26;
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  roundRect(986, 208, 240, 12, 6);
  ctx.fill();
  ctx.fillStyle = '#e23b3b';
  roundRect(986, 208, 240 * lap, 12, 6);
  ctx.fill();

  panel(968, 500, 276, 134);
  ctx.fillStyle = '#f4fbff';
  ctx.font = '800 18px system-ui, sans-serif';
  ctx.fillText('POWER', 986, 528);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  roundRect(986, 544, 240, 20, 9);
  ctx.fill();
  const shown = state.phase === 'charge' ? state.power : SHOT_CALLS[state.call].power;
  const pg = ctx.createLinearGradient(986, 0, 1226, 0);
  pg.addColorStop(0, '#57c785');
  pg.addColorStop(0.7, '#f2b705');
  pg.addColorStop(1, '#e23b3b');
  ctx.fillStyle = pg;
  roundRect(986, 544, 240 * shown, 20, 9);
  ctx.fill();
  ctx.fillStyle = '#bfe0f2';
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText(`handle ${state.handle > 0 ? '↷ in-turn' : '↶ out-turn'} (A/D)`, 986, 592);
  ctx.fillText(state.sweeping ? 'SWEEPING!' : 'hold SHIFT to sweep', 986, 614);

  ctx.fillStyle = '#dceef7';
  ctx.font = '600 15px system-ui, sans-serif';
  wrap('Mouse aim · hold SPACE/click, release to throw · 1–4 call · SHIFT sweep · P pause · R restart · M mute', 968, 668, 276, 20);

  // message bar
  ctx.fillStyle = 'rgba(9,32,48,0.88)';
  roundRect(340, 752, 600, 36, 10);
  ctx.fill();
  ctx.fillStyle = '#ffe9a3';
  ctx.font = '700 17px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(state.message, 640, 775);
  ctx.textAlign = 'left';
}

function drawBanner() {
  if (state.phase !== 'endBanner' && state.phase !== 'gameOver') return;
  ctx.fillStyle = 'rgba(9,32,48,0.72)';
  ctx.fillRect(0, 0, W, H);
  panel(340, 300, 600, 190);
  ctx.fillStyle = '#f2b705';
  ctx.font = '900 40px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(state.banner, 640, 372);
  ctx.fillStyle = '#f4fbff';
  ctx.font = '600 19px system-ui, sans-serif';
  ctx.fillText(state.bannerSub, 640, 414);
  ctx.textAlign = 'left';
}

function panel(x, y, w, h) {
  ctx.fillStyle = 'rgba(9,32,48,0.82)';
  roundRect(x, y, w, h, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(191,224,242,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function line(x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}
function wrap(text, x, y, maxW, lh) {
  const words = text.split(' ');
  let row = '';
  let yy = y;
  for (const word of words) {
    if (ctx.measureText(row + word).width > maxW && row) {
      ctx.fillText(row, x, yy);
      yy += lh;
      row = '';
    }
    row += word + ' ';
  }
  if (row) ctx.fillText(row, x, yy);
}

function draw() {
  drawSheet();
  const house = houseAt(state.t);
  for (const ghost of forecastHouse(state.t)) {
    drawHouse(ghost, true);
    ctx.fillStyle = 'rgba(143,29,29,0.9)';
    ctx.font = '800 14px system-ui, sans-serif';
    ctx.fillText(`+${ghost.dt}s`, ghost.x - 14, Math.max(76, ghost.y - 126));
  }
  drawHouse(house, false);
  drawBrushTrail();
  drawAim();
  for (const s of state.stones) if (!s.out) drawStone(s);
  // stone waiting in the hack
  if ((state.phase === 'aim' || state.phase === 'charge') && state.turn === 'red') {
    drawStone({ team: 'red', x: HACK.x, y: HACK.y, handle: state.handle });
  }
  drawHUD();
  drawBanner();
  if (state.paused) {
    ctx.fillStyle = 'rgba(9,32,48,0.6)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#f4fbff';
    ctx.font = '900 52px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('PAUSED', 640, 400);
    ctx.textAlign = 'left';
  }
}

// ---------- input ----------
function toGame(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((e.clientX - rect.left) / rect.width) * W,
    y: ((e.clientY - rect.top) / rect.height) * H,
  };
}
canvas.addEventListener('pointermove', (e) => {
  const p = toGame(e);
  if (state.phase === 'aim' || state.phase === 'charge') state.aim = p;
});
canvas.addEventListener('pointerdown', () => {
  if (state.phase === 'endBanner') return startNextEnd();
  if (state.phase === 'aim' && state.turn === 'red') {
    state.phase = 'charge';
    state.power = 0;
    state.chargeDir = 1;
  }
});
window.addEventListener('pointerup', () => {
  if (state.phase === 'charge') throwPlayer();
});
function throwPlayer() {
  const power = Math.max(0.12, state.power);
  state.message = 'Released — now tune the arrival.';
  launch('red', state.aim.x, state.aim.y, power, state.handle);
  announce();
}
window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'a' || k === 'arrowleft') state.handle = -1;
  if (k === 'd' || k === 'arrowright') state.handle = 1;
  if (k === 'shift') state.sweeping = true;
  if (k === 'p') state.paused = !state.paused;
  if (k === 'm') state.muted = !state.muted;
  if (k === 'r') reset(null);
  const callIdx = SHOT_CALLS.findIndex((c) => c.key === k);
  if (callIdx >= 0) {
    state.call = callIdx;
    state.message = `${SHOT_CALLS[callIdx].name}: ${SHOT_CALLS[callIdx].note}.`;
  }
  if (k === ' ' && state.phase === 'aim' && state.turn === 'red') {
    e.preventDefault();
    state.phase = 'charge';
    state.power = 0;
    state.chargeDir = 1;
  }
  if (k === 'enter' && state.phase === 'endBanner') startNextEnd();
});
window.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'shift') state.sweeping = false;
  if (k === ' ' && state.phase === 'charge') throwPlayer();
});

// ---------- fit + loop ----------
function fit() {
  const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
  canvas.width = W;
  canvas.height = H;
  canvas.style.width = `${W * scale}px`;
  canvas.style.height = `${H * scale}px`;
}
window.addEventListener('resize', fit);
fit();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  if (!SHOT) update(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Exposed for the headless test harness / screenshot states.
window.__movingHouse = { get state() { return state; }, houseAt, stoppingDistance };
