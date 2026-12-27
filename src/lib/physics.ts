import type { CanvasMotion, HoleConfig, PendulumConfig, SimulationSettings } from './types';

// SI units throughout. Y points up, positive Z is down the sheet in plan view.
export const G = 9.81;
export const STEP = 1 / 120;
export const PAPER = 1.8;
export const OUTLET = 0.09; // distance below the centre of mass
export const CLEARANCE = 0.095;
const RELEASE_SCALE = 0.76; // horizontal metres per unit in saved setups

export interface Vector { x: number; y: number; z: number }
export interface Bob { r: Vector; v: Vector }
export type Launch = Pick<SimulationSettings, 'pendulum' | 'dropPosition' | 'throwMode' | 'throwSpeed'>;

const dot = (a: Vector, b: Vector) => a.x * b.x + a.y * b.y + a.z * b.z;
const scale = (a: Vector, k: number) => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const add = (a: Vector, b: Vector) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });

export function releaseFromPaper(x: number, z: number) {
  const factor = Math.min(1 / RELEASE_SCALE, 1.1 / (Math.hypot(x, z) || 1));
  return { x: x * factor, y: z * factor };
}

export function launchInfo(s: Launch) {
  const { stringLength: L, frequencyRatio: ratio } = s.pendulum;
  const dist = Math.hypot(s.dropPosition.x, s.dropPosition.y);
  // Limit the release, never clip a moving bob. Keep some headroom for the
  // extra potential of the optional anisotropic (Y-suspension) art mode.
  const radius = Math.min(dist * RELEASE_SCALE, 0.69 * L / Math.max(1, ratio));
  const drop = Math.sqrt(L * L - radius * radius);
  const angle = Math.asin(radius / L) * 180 / Math.PI;
  // For a steady conical orbit v²/r = g tan(theta). A true drop starts at rest.
  const circular = radius * Math.sqrt(G / drop);
  const z = radius * s.dropPosition.y / (dist || 1);
  const potential = G * (L - drop + (ratio ** 2 - 1) * z * z / (2 * L));
  const maxEnergy = G * L * (0.48 + 0.22 * Math.min(1, ratio ** 2));
  const limit = Math.sqrt(Math.max(0, 2 * (maxEnergy - potential)));
  return { radius, angle, speed: s.throwMode === 'drop' ? 0 : Math.min(circular * s.throwSpeed, limit) };
}

export function release(s: Launch): Bob {
  const { radius, speed } = launchInfo(s);
  const a = Math.atan2(s.dropPosition.y, s.dropPosition.x);
  const v = s.throwMode === 'throw-cw' ? speed : -speed;
  return {
    r: { x: radius * Math.cos(a), y: -Math.sqrt(s.pendulum.stringLength ** 2 - radius ** 2), z: radius * Math.sin(a) },
    v: { x: -v * Math.sin(a), y: 0, z: v * Math.cos(a) },
  };
}

export function worldPosition(r: Vector, length: number): Vector {
  return { x: r.x, y: r.y + length + OUTLET + CLEARANCE, z: r.z };
}

function acceleration(r: Vector, p: PendulumConfig) {
  // Frequency ratio 1 is the unconstrained azimuth of a spherical pendulum.
  // Other ratios add a lateral spring chosen for the requested small-angle ratio.
  return { x: 0, y: -G, z: -G * (p.frequencyRatio ** 2 - 1) * r.z / p.stringLength };
}

/** Symmetric kick / great-circle drift / kick on the sphere. The drift
 * integrates the constraint force exactly, including through the vertical.
 * Precession follows from the dynamics, with no imposed rotation or phase. */
export function advanceBob(b: Bob, p: PendulumConfig, fill: number) {
  const L = p.stringLength;
  function kick() {
    const a = acceleration(b.r, p);
    const tangent = add(a, scale(b.r, -dot(b.r, a) / (L * L)));
    b.v = add(b.v, scale(tangent, STEP / 2));
    // Bearing friction plus quadratic air resistance. A lighter, empty pail
    // presents the same frontal area. Setting damping to zero is lossless.
    const drag = 2 * p.damping + (p.damping > 0 ? 0.016 * Math.sqrt(dot(b.v, b.v)) / (0.65 + 3.1 * fill) : 0);
    b.v = scale(b.v, Math.exp(-drag * STEP / 2));
  }
  kick();
  const omega = Math.sqrt(dot(b.v, b.v)) / L;
  const c = Math.cos(omega * STEP), s = Math.sin(omega * STEP);
  const r = add(scale(b.r, c), scale(b.v, omega ? s / omega : STEP));
  const v = add(scale(b.v, c), scale(b.r, -omega * s));
  // Remove floating point drift in both invariants before the next kick.
  b.r = scale(r, L / Math.sqrt(dot(r, r)));
  b.v = add(v, scale(b.r, -dot(v, b.r) / (L * L)));
  kick();
}

export function outlet(hole: HoleConfig, thickness: number) {
  const k = Math.min(PAPER, 0.067 / (Math.hypot(hole.offsetX, hole.offsetY) || 1));
  return { x: hole.offsetX * k, z: hole.offsetY * k, color: hole.color,
    radius: Math.min(0.011, thickness * hole.thickness * 0.00135) };
}
export type Outlet = ReturnType<typeof outlet>;

export const VOLUME = 0.0035; // usable volume in m³ (3.5 L)
export function exitSpeed(b: Bob, p: PendulumConfig, fill: number, viscosity: number) {
  // Effective gravity in the co-moving bucket is tension per unit mass.
  const normal = (dot(b.v, b.v) + dot(acceleration(b.r, p), b.r)) / p.stringLength;
  const head = 0.147 * fill;
  return 0.82 * Math.sqrt(2 * Math.max(0, normal) * head) / (1 + 1.45 * viscosity);
}

export interface Flight { origin: Vector; velocity: Vector; duration: number }
export function flight(origin: Vector, velocity: Vector): Flight {
  const duration = (velocity.y + Math.sqrt(velocity.y ** 2 + 2 * G * origin.y)) / G;
  return { origin, velocity, duration };
}

export function inFlight(f: Flight, age: number): Vector {
  const t = Math.min(age, f.duration);
  const p = add(f.origin, scale(f.velocity, t));
  p.y = Math.max(0, p.y - G * t * t / 2);
  return p;
}

export function emit(b: Bob, L: number, hole: Outlet, exit: number): Flight {
  const n = scale(b.r, -1 / L), dn = scale(b.v, -1 / L);
  // Same shortest-arc rotation (up -> n) as the bucket mesh. Differentiate
  // the rotated hole offset so the paint inherits the rim's velocity too.
  const u = n.x * hole.x + n.z * hole.z;
  const du = dn.x * hole.x + dn.z * hole.z;
  const k = u / (1 + n.y), dk = (du - k * dn.y) / (1 + n.y);
  const offset = { x: hole.x - n.x * k, y: -u, z: hole.z - n.z * k };
  const dv = { x: -dn.x * k - n.x * dk, y: -du, z: -dn.z * k - n.z * dk };
  const origin = add(worldPosition(b.r, L), add(offset, scale(n, -OUTLET)));
  const velocity = add(add(b.v, dv), add(scale(dn, -OUTLET), scale(n, -exit)));
  return flight(origin, velocity);
}

export function calcCanvasOffset(t: number, motion: CanvasMotion): { ox: number; oy: number } {
  if (motion.mode === 'still' || motion.amplitude === 0) return { ox: 0, oy: 0 };

  const a = motion.amplitude * 0.15;
  const w = motion.speed * 0.5;
  const decay = Math.exp(-(motion.damping || 0) * t);

  switch (motion.mode) {
    case 'circular':
      return { ox: a * decay * Math.cos(w * t), oy: a * decay * Math.sin(w * t) };
    case 'linear-x':
      return { ox: a * decay * Math.sin(w * t), oy: 0 };
    case 'linear-y':
      return { ox: 0, oy: a * decay * Math.sin(w * t) };
    case 'figure8':
      return { ox: a * decay * Math.sin(w * t), oy: a * decay * Math.sin(w * t * 2) * 0.5 };
    default:
      return { ox: 0, oy: 0 };
  }
}

/** Plateau–Rayleigh breakup: how starved the paint stream is (0 = continuous jet,
 *  1 = fully broken into drops). A real thin stream from a near-empty bucket doesn't
 *  just stop — surface tension pinches it into droplets, so the drawn line sputters
 *  into beads and gaps before the paint runs out. Viscous paint holds a continuous
 *  thread longer (breakup onset at lower flow). */
export function calcStreamBreakup(normFlow: number, viscosity: number): number {
  const onset = 0.14 + (1 - viscosity) * 0.08;
  if (normFlow >= onset) return 0;
  return Math.min(1, Math.pow(1 - normFlow / onset, 1.4));
}

// ── Liquid rope coiling ──
// A viscous stream falling onto a surface that moves slower than the jet buckles
// and coils like poured honey — the classic "liquid rope coiling" instability.
// In pendulum painting this is what thick paint does when the bucket dawdles:
// instead of laying a straight line it stacks tiny loops. We model the landing
// point of the stream as a small circle traced around the point directly beneath
// the hole. Deliberately rng-FREE (pure function of t), so the offset is baked
// into the stored point coordinates and the WYSIWYG export replays it for free.
/** Buckling frequency (rad/s). At 120 Hz one loop spans ~16 sim steps —
 *  comfortably resolved, no aliasing. */
const COIL_FREQ = 46;
/** Thinner paint splashes/stretches rather than ropes — no coiling below this. */
const COIL_ONSET_VISC = 0.45;
/** Coiling only happens when the bucket moves slower than the falling jet
 *  (physics units — the settling phase and the tips of narrow drop-fans). */
const COIL_SPEED_MAX = 0.35;
/** Max coil radius in stream radii — real coils are a couple of stream widths. */
const COIL_RADIUS = 2.6;

/** Landing offset of a coiling viscous stream (normalized canvas units).
 *  Returns {0,0} for thin paint or a fast-moving bucket — most of the pattern
 *  is untouched; coils appear only where real paint would coil. `phase` keeps
 *  multiple holes from coiling in sync (pass e.g. holeIndex · golden angle). */
export function calcRopeCoiling(
  t: number,
  speed: number,
  viscosity: number,
  streamRadius: number,
  phase: number,
): { dx: number; dy: number } {
  const thick = (viscosity - COIL_ONSET_VISC) / (1 - COIL_ONSET_VISC);
  if (thick <= 0) return { dx: 0, dy: 0 };
  const slow = 1 - speed / COIL_SPEED_MAX;
  if (slow <= 0) return { dx: 0, dy: 0 };
  // slow² ramps the coil in gently as the bucket decelerates.
  const r = streamRadius * COIL_RADIUS * Math.min(thick, 1) * slow * slow;
  const a = COIL_FREQ * t + phase;
  return { dx: r * Math.cos(a), dy: r * Math.sin(a) };
}
