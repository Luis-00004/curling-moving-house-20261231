// Moving House — pure curling physics, shared by the game and its tests.
// The house orbits slowly; forecastHouse tells the player where it will be
// when a stone arrives, so release timing is the core skill.

export const SHEET = { x: 340, y: 56, w: 600, h: 688 };
export const HOUSE_HOME = { x: 640, y: 212 };
export const HOUSE_ORBIT = { rx: 96, ry: 30, period: 26 }; // seconds per lap
export const STONE_R = 17;
export const FRICTION = 26; // px/s^2 of deceleration on clean ice
export const CURL = 9; // lateral px/s^2 at full handle, fading with speed

/** House centre at time t (seconds). Deterministic, no state. */
export function houseAt(t) {
  const a = (t / HOUSE_ORBIT.period) * Math.PI * 2;
  return {
    x: HOUSE_HOME.x + Math.cos(a) * HOUSE_ORBIT.rx,
    y: HOUSE_HOME.y + Math.sin(a) * HOUSE_ORBIT.ry,
  };
}

/** Ghost positions of the house at t+4, t+8, t+12 for the forecast rings. */
export function forecastHouse(t) {
  return [4, 8, 12].map((dt) => ({ dt, ...houseAt(t + dt) }));
}

/** Seconds for a stone launched at speed v to cover distance d (friction). */
export function travelTime(v, d) {
  const disc = v * v - 2 * FRICTION * d;
  if (disc <= 0) return v / FRICTION; // stops short
  return (v - Math.sqrt(disc)) / FRICTION;
}

/** Stopping distance for launch speed v. */
export function stoppingDistance(v) {
  return (v * v) / (2 * FRICTION);
}

/**
 * Advance one stone by dt. stone: {x,y,vx,vy,handle,sweeping}
 * Sweeping cuts friction to 45% and straightens curl to 10% — it buys
 * distance and kills bend, which also changes WHEN the stone arrives,
 * and therefore where the moving house is when it gets there.
 */
export function stepStone(s, dt) {
  const speed = Math.hypot(s.vx, s.vy);
  if (speed <= 0) return s;
  const friction = FRICTION * (s.sweeping ? 0.45 : 1);
  const curl = CURL * s.handle * (s.sweeping ? 0.1 : 1) * Math.min(1, speed / 160);
  // lateral direction, perpendicular to travel
  const px = -s.vy / speed;
  const py = s.vx / speed;
  s.vx += px * curl * dt;
  s.vy += py * curl * dt;
  const ns = Math.hypot(s.vx, s.vy);
  const dec = friction * dt;
  if (ns <= dec) {
    s.vx = 0;
    s.vy = 0;
  } else {
    s.vx *= (ns - dec) / ns;
    s.vy *= (ns - dec) / ns;
  }
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  return s;
}

/** Elastic collision between two equal-mass stones with restitution. */
export function collide(a, b, restitution = 0.92) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const min = STONE_R * 2;
  if (dist === 0 || dist >= min) return false;
  const nx = dx / dist;
  const ny = dy / dist;
  const overlap = (min - dist) / 2;
  a.x -= nx * overlap;
  a.y -= ny * overlap;
  b.x += nx * overlap;
  b.y += ny * overlap;
  const dvx = b.vx - a.vx;
  const dvy = b.vy - a.vy;
  const rel = dvx * nx + dvy * ny;
  if (rel >= 0) return true; // separating already
  const impulse = (-(1 + restitution) * rel) / 2;
  a.vx -= impulse * nx;
  a.vy -= impulse * ny;
  b.vx += impulse * nx;
  b.vy += impulse * ny;
  return true;
}

/** True when a stone has left the sheet (out of play). */
export function outOfSheet(s) {
  return (
    s.x < SHEET.x - STONE_R ||
    s.x > SHEET.x + SHEET.w + STONE_R ||
    s.y < SHEET.y - STONE_R ||
    s.y > SHEET.y + SHEET.h + STONE_R
  );
}

/**
 * Score an end: only stones inside the 12-foot ring (r=118 here) count;
 * the team with the closest stone scores one per stone closer than the
 * opponent's best. Returns {red, yellow, shot} where shot is the team
 * holding shot (closest stone) or null.
 */
export function scoreEnd(stones, house) {
  const ring = 118;
  const ranked = stones
    .filter((s) => !s.out)
    .map((s) => ({ team: s.team, d: Math.hypot(s.x - house.x, s.y - house.y) }))
    .filter((s) => s.d <= ring)
    .sort((a, b) => a.d - b.d);
  if (!ranked.length) return { red: 0, yellow: 0, shot: null };
  const shot = ranked[0].team;
  let count = 0;
  for (const s of ranked) {
    if (s.team !== shot) break;
    count++;
  }
  return { red: shot === 'red' ? count : 0, yellow: shot === 'yellow' ? count : 0, shot };
}

/** Seeded RNG (mulberry32) so AI and shot modes are reproducible. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
