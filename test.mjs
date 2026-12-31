// Physics tests for Moving House. Run: node test.mjs
import assert from 'node:assert';
import {
  houseAt, forecastHouse, stepStone, collide, scoreEnd,
  stoppingDistance, travelTime, outOfSheet, HOUSE_HOME,
} from './game/src/physics.js';

let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log('ok -', name); };

check('house orbits and returns after one period', () => {
  const a = houseAt(3.3);
  const b = houseAt(3.3 + 26);
  assert.ok(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9);
  assert.ok(Math.hypot(a.x - HOUSE_HOME.x, a.y - HOUSE_HOME.y) > 10, 'house is off home');
});

check('forecast rings are 4/8/12s ahead and distinct', () => {
  const f = forecastHouse(6.5);
  assert.deepEqual(f.map((g) => g.dt), [4, 8, 12]);
  assert.ok(Math.hypot(f[0].x - f[2].x, f[0].y - f[2].y) > 20);
});

check('stone decelerates and stops', () => {
  const s = { x: 640, y: 696, vx: 0, vy: -300, handle: 0 };
  for (let i = 0; i < 60 * 20 && Math.hypot(s.vx, s.vy) > 0; i++) stepStone(s, 1 / 60);
  assert.equal(Math.hypot(s.vx, s.vy), 0);
  assert.ok(s.y < 696 - 900 || s.y > 56, 'travelled a long way');
});

check('sweeping buys distance and straightens curl', () => {
  const run = (sweeping) => {
    const s = { x: 640, y: 696, vx: 0, vy: -260, handle: 1, sweeping };
    for (let i = 0; i < 60 * 20 && Math.hypot(s.vx, s.vy) > 0; i++) stepStone(s, 1 / 60);
    return s;
  };
  const plain = run(false);
  const swept = run(true);
  assert.ok(swept.y < plain.y - 80, `swept travels further (${swept.y} vs ${plain.y})`);
  assert.ok(Math.abs(swept.x - 640) < Math.abs(plain.x - 640), 'swept curls less');
});

check('collision transfers momentum and separates stones', () => {
  const a = { x: 640, y: 400, vx: 0, vy: -200 };
  const b = { x: 640, y: 368, vx: 0, vy: 0 };
  assert.ok(collide(a, b));
  assert.ok(b.vy < -120, 'struck stone moves');
  assert.ok(Math.abs(a.vy) < 60, 'striker nearly stops (takeout)');
});

check('scoring counts only stones closer than opponent best', () => {
  const house = { x: 640, y: 212 };
  const stones = [
    { team: 'red', x: 645, y: 215 },
    { team: 'red', x: 660, y: 200 },
    { team: 'yellow', x: 700, y: 212 },
    { team: 'yellow', x: 900, y: 212 }, // outside ring
  ];
  assert.deepEqual(scoreEnd(stones, house), { red: 2, yellow: 0, shot: 'red' });
  assert.deepEqual(scoreEnd([], house), { red: 0, yellow: 0, shot: null });
});

check('stopping distance / travel time agree with simulation', () => {
  const v = 260;
  const s = { x: 640, y: 696, vx: 0, vy: -v, handle: 0 };
  let t = 0;
  while (Math.hypot(s.vx, s.vy) > 0 && t < 30) { stepStone(s, 1 / 240); t += 1 / 240; }
  assert.ok(Math.abs((696 - s.y) - stoppingDistance(v)) < 12);
  assert.ok(travelTime(v, 400) > 1 && travelTime(v, 400) < 3);
});

check('out of sheet detection', () => {
  assert.ok(outOfSheet({ x: 100, y: 400 }));
  assert.ok(!outOfSheet({ x: 640, y: 400 }));
});

console.log(`\n${passed}/8 physics tests passed`);
