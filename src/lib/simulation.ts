import {
  advanceBob, calcCanvasOffset, calcRopeCoiling, calcStreamBreakup,
  emit, exitSpeed, flight, inFlight, outlet, release, G, PAPER, STEP, VOLUME,
  type Flight, type Vector, type Bob,
} from './physics';
import { mulberry32, type Rng } from './painter';
import type { SimulationSettings, PaintPoint } from './types';

export const MAX_POINTS = 1_000_000;

export interface Parcel extends Flight {
  born: number;
  hole: number;
  radius: number;
  exit: number;
  settings: SimulationSettings;
}

interface Landing { x: number; y: number; rawX: number; rawY: number; born: number; at: number }

// Each object holds the settings in effect at launch. React settings are
// immutable, so a mid-flight colour or viscosity edit leaves old drops alone.
export class Painting {
  readonly bob: Bob;
  readonly jets: Parcel[][] = [];
  readonly splashes: Parcel[] = [];
  readonly landed: ({ hit: Vector; born: number } | undefined)[] = [];
  private last: (Landing | undefined)[] = [];
  private pools: number[] = [];
  private rng: Rng;
  private tick = 0;
  private budget = 0;
  private sealed = false;
  private remaining = MAX_POINTS;
  fill: number;
  done = false;

  constructor(s: SimulationSettings, layer = 1, points = 0) {
    this.bob = release(s);
    this.fill = s.paint.bucketCapacity / 100;
    this.jets = s.paint.holes.map(() => []);
    this.rng = mulberry32((Math.imul(s.seed ?? 1, 2654435761) + layer * 7919) >>> 0);
    this.remaining -= points;
  }

  get time() { return this.tick * STEP; }

  // A higher playback rate schedules more of the very same physical steps.
  advance(seconds: number, settings: SimulationSettings, paint: (point: PaintPoint) => void) {
    this.budget += seconds * settings.speed;
    while (this.budget >= STEP - 1e-10 && !this.done) {
      this.budget -= STEP;
      this.step(settings, paint);
    }
  }

  /** Shut the outlets, letting already airborne paint reach the paper. */
  finish(settings: SimulationSettings, paint: (point: PaintPoint) => void) {
    this.sealed = true;
    while (!this.done) this.step(settings, paint);
  }

  private step(s: SimulationSettings, paint: (point: PaintPoint) => void) {
    const ps = s.paint;
    const exit = exitSpeed(this.bob, s.pendulum, this.fill, ps.viscosity);
    if (!this.sealed && exit > 0) {
      let area = 0;
      const starve = calcStreamBreakup(exit / 1.1, ps.viscosity);
      for (let i = 0; i < this.jets.length; i++) {
        const h = outlet(ps.holes[i], ps.baseThickness);
        area += Math.PI * h.radius ** 2;
        // Surface tension breaks the jet into beads as the head falls.
        if (starve && this.rng() < starve * 0.93) continue;
        this.jets[i].push({
          ...emit(this.bob, s.pendulum.stringLength, h, exit),
          hole: i, radius: h.radius * (1 + starve * 0.45), exit, born: this.time, settings: s,
        });
      }
      this.fill = Math.max(0, this.fill - area * exit * STEP / VOLUME);
    }
    advanceBob(this.bob, s.pendulum, this.fill);
    this.tick++;
    let airborne = false;
    for (const stream of [...this.jets, this.splashes]) {
      // Arrival order may differ from release order, particularly after a
      // viscosity change. Compact in place, retaining launch order for 3D.
      let live = 0;
      for (const drop of stream) {
        if (this.time < drop.born + drop.duration) {
          stream[live++] = drop;
          airborne = true;
        } else if (this.remaining > 0) {
          this.land(drop, paint);
        }
      }
      stream.length = live;
    }
    if (this.remaining <= 0 || ((!this.fill || this.sealed) && !airborne)) this.done = true;
  }

  private land(d: Parcel, paint: (point: PaintPoint) => void) {
    const s = d.settings, ps = s.paint, i = d.hole;
    const at = d.born + d.duration;
    const hit = inFlight(d, d.duration);
    const offset = calcCanvasOffset(at, s.canvasMotion);
    const x = 0.5 + hit.x / PAPER + offset.ox;
    const y = 0.5 + hit.z / PAPER + offset.oy;
    const point: PaintPoint = {
      x, y, radius: d.radius / PAPER, color: ps.holes[i].color, opacity: ps.opacity,
      viscosity: ps.viscosity, seed: (this.rng() * 0xffffffff) >>> 0,
      blend: ps.wetBlend, shadow: s.paintShadow, sym: s.symmetry,
    };
    if (!d.exit) {
      this.remaining--;
      paint({ ...point, impact: true, isSplash: true, vx: d.velocity.x * STEP / PAPER, vy: d.velocity.z * STEP / PAPER });
      return;
    }

    this.landed[i] = { hit, born: d.born };
    const prev = this.last[i];
    const continuous = prev && Math.abs(d.born - prev.born - STEP) < 1e-7;
    const distance = prev ? Math.hypot(x - prev.rawX, y - prev.rawY) * PAPER : 0;
    const speed = continuous ? distance / Math.max(at - prev.at, STEP / 2) : Math.hypot(d.velocity.x, d.velocity.z);
    // Laid volume per length = flow / contact speed. Spread the round
    // cross-section into a shallow bead, regularising the turning points.
    const radius = point.radius * Math.sqrt(d.exit / (speed + 0.13)) * (2.4 - 0.85 * ps.viscosity);
    const coil = calcRopeCoiling(at, speed, ps.viscosity, radius, i * 2.618);
    const jitter = radius * (1 - ps.viscosity) * 0.12;
    point.x += coil.dx + (this.rng() - 0.5) * jitter;
    point.y += coil.dy + (this.rng() - 0.5) * jitter;
    point.radius = radius * (0.96 + this.rng() * 0.08);
    point.brushType = ps.brushType;
    point.speed = speed;
    point.poured = ps.brushType === 'bucket';
    if (continuous) {
      point.fromX = prev.x;
      point.fromY = prev.y;
    } else {
      point.isSplash = point.impact = true;
    }
    this.last[i] = { x: point.x, y: point.y, rawX: x, rawY: y, born: d.born, at };
    // At rest the jet continues to feed a puddle. Its area grows with the
    // delivered volume. Sample the edge at 10 Hz, retaining the fine coils.
    if (speed < 0.01 && Math.hypot(d.velocity.x, d.velocity.z) < 0.01 &&
        Math.hypot(this.bob.r.x, this.bob.r.z) < 0.004 && s.canvasMotion.mode === 'still') {
      const depth = 0.002 + ps.viscosity * 0.005;
      this.pools[i] = (this.pools[i] ?? 0) + d.radius ** 2 * d.exit * STEP / depth;
      const pool = Math.sqrt(this.pools[i]) / PAPER;
      if (pool > radius && (this.tick % 12 === 0 || !continuous)) {
        point.x = x;
        point.y = y;
        point.radius = pool;
        point.isPool = true;
      }
    }
    this.remaining--;
    paint(point);

    const down = G * d.duration - d.velocity.y;
    const intensity = ps.splashIntensity * (1 - ps.viscosity) * Math.min(1, d.exit * 2);
    if (ps.splashEnabled && this.rng() < Math.max(0, down - 1) * intensity * 0.22) {
      const a = Math.atan2(d.velocity.z, d.velocity.x) + (this.rng() - 0.5) * 5;
      const v = (0.1 + this.rng() * 0.36) * down * intensity;
      const velocity = { x: Math.cos(a) * v, y: (0.04 + this.rng() * 0.22) * down, z: Math.sin(a) * v };
      this.splashes.push({
        ...flight({ ...hit, y: 0 }, velocity), born: at, hole: i,
        radius: d.radius * (0.09 + this.rng() ** 2 * 0.38), exit: 0, settings: s,
      });
    }
  }
}
