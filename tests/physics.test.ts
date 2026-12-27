import assert from 'node:assert/strict';
import { test } from 'node:test';
import { advanceBob, CLEARANCE, emit, G, inFlight, launchInfo, outlet, release, STEP, exitSpeed, VOLUME } from '../src/lib/physics';
import { createDefaultSettings, presets } from '../src/lib/presets';
import { Painting } from '../src/lib/simulation';
import { decodeShare, encodeShare } from '../src/lib/share';
import type { PaintPoint } from '../src/lib/types';

const close = (a: number, b: number, tolerance = 1e-8) => assert.ok(Math.abs(a - b) < tolerance, `${a} vs ${b}`);

test('a small release from rest traces a plane, with the small-angle period', () => {
  const s = createDefaultSettings();
  s.dropPosition = { x: 0.01, y: 0 };
  s.throwMode = 'drop';
  s.pendulum.damping = 0;
  const b = release(s);
  close(launchInfo(s).speed, 0);
  let t = 0;
  while (b.r.x > 0 && t < 2) { advanceBob(b, s.pendulum, 1); t += STEP; }
  close(b.r.z, 0);
  close(4 * t, 2 * Math.PI * Math.sqrt(s.pendulum.stringLength / G), 4 * STEP);
});

test('fixed length, tangential velocity, energy and angular momentum over 120 s', () => {
  const s = createDefaultSettings();
  s.pendulum.damping = 0;
  const b = release(s), L = s.pendulum.stringLength;
  const energy = () => (b.v.x ** 2 + b.v.y ** 2 + b.v.z ** 2) / 2 + G * (L + b.r.y);
  const spin = () => b.r.x * b.v.z - b.r.z * b.v.x;
  const initial = energy(), momentum = spin();
  for (let i = 0; i < 120 / STEP; i++) {
    advanceBob(b, s.pendulum, 1);
    close(Math.hypot(b.r.x, b.r.y, b.r.z), L);
    close(b.v.x * b.r.x + b.v.y * b.r.y + b.v.z * b.r.z, 0);
    close(energy(), initial, initial * 0.0002);
    close(spin(), momentum);
  }
});

test('a conical throw stays circular without drag, damping shrinks it', () => {
  const s = createDefaultSettings();
  s.throwSpeed = 1;
  const b = release(s), damped = release(s);
  const r = launchInfo(s).radius;
  for (let i = 0; i < 20 / STEP; i++) {
    advanceBob(b, { ...s.pendulum, damping: 0 }, 1);
    advanceBob(damped, s.pendulum, 1);
    close(Math.hypot(b.r.x, b.r.z), r, 0.0002);
  }
  assert.ok(Math.hypot(damped.r.x, damped.r.z) < 0.85 * r);
});

test('a jet leaves the real outlet, retains tangential speed and falls under gravity', () => {
  const s = createDefaultSettings(), L = s.pendulum.stringLength;
  const h = outlet(s.paint.holes[0], s.paint.baseThickness);
  const moving = emit(release(s), L, h, 0.7);
  assert.ok(inFlight(moving, moving.duration).z < moving.origin.z);
  s.dropPosition = { x: 0, y: 0 };
  const b = release(s), d = emit(b, L, h, 0);
  close(d.origin.y, CLEARANCE);
  close(d.duration, Math.sqrt(2 * CLEARANCE / G));
  close(inFlight(d, d.duration).y, 0);
  close(exitSpeed(b, s.pendulum, 1, 0.4), 2 * exitSpeed(b, s.pendulum, 0.25, 0.4));
});

test('no early marks, colour changes only affect new paint, final drops land after cutoff', () => {
  const s = createDefaultSettings(), run = new Painting(s), points: PaintPoint[] = [];
  const sink = (p: PaintPoint) => points.push(p);
  run.advance(0.05, s, sink);
  assert.equal(points.length, 0);
  const changed = { ...s, paint: { ...s.paint, holes: [{ ...s.paint.holes[0], color: '#ffff00' }] } };
  run.advance(0.3, changed, sink);
  const count = points.length;
  run.finish(changed, sink);
  assert.ok(points.length > count);
  assert.equal(points[0].color, s.paint.holes[0].color);
  assert.ok(points.some(p => p.color === '#ffff00'));
  assert.ok(run.done && !run.jets[0].length && !run.splashes.length);
});

test('same painting at 30 and 144 Hz, at 1× and 5×, and from a shared link', () => {
  function play(fps: number, speed: number) {
    const s = { ...createDefaultSettings(), speed };
    const copy = decodeShare(encodeShare(s))!;
    const run = new Painting(copy), points: PaintPoint[] = [];
    for (let i = 0; i < fps * 5 / speed; i++) run.advance(1 / fps, copy, p => points.push(p));
    close(run.time, 5);
    return points;
  }
  assert.deepEqual(play(30, 1), play(144, 5));
});

test('all presets finish, including multiple simultaneous jets', () => {
  for (const preset of presets) {
    const s = { ...createDefaultSettings(), ...preset.settings };
    const run = new Painting(s);
    let points = 0;
    run.advance(600, s, p => {
      assert.ok(Number.isFinite(p.x + p.y + p.radius));
      assert.ok(Math.max(Math.abs(p.x - 0.5), Math.abs(p.y - 0.5)) <= 0.5, preset.name);
      points++;
    });
    assert.ok(run.done && run.fill === 0 && points > 200, preset.name);
  }
});

test('a stationary jet forms a growing pool without false contact velocity', () => {
  for (const viscosity of [0.35, 0.8, 1]) {
    const s = createDefaultSettings();
    s.dropPosition = { x: 0, y: 0 };
    s.paint.viscosity = viscosity;
    s.paint.splashEnabled = false;
    const run = new Painting(s), pools: number[] = [];
    run.advance(3, s, p => {
      close(p.speed!, 0);
      if (p.isPool) pools.push(p.radius);
    });
    assert.ok(pools.length > 1 && pools.at(-1)! > pools[0]);
  }
});

test('drain rate uses the sum of outlet areas once, independent of speed setting', () => {
  const s = createDefaultSettings();
  s.paint.holes.push({ ...s.paint.holes[0], thickness: 0.5 });
  const run = new Painting(s), start = run.fill;
  const speed = exitSpeed(run.bob, s.pendulum, start, s.paint.viscosity);
  const area = Math.PI * outlet(s.paint.holes[0], s.paint.baseThickness).radius ** 2;
  run.advance(STEP / 5, { ...s, speed: 5 }, () => assert.fail('instant hit'));
  close(start - run.fill, 1.25 * area * speed * STEP / VOLUME, 1e-12);
});

test('clockwise and counterclockwise launches mirror one another', () => {
  const s = createDefaultSettings();
  s.dropPosition.y = 0;
  const left = release(s), right = release({ ...s, throwMode: 'throw-cw' });
  for (let i = 0; i < 600; i++) {
    advanceBob(left, s.pendulum, 0.7);
    advanceBob(right, s.pendulum, 0.7);
    close(left.r.x, right.r.x);
    close(left.r.z, -right.r.z);
  }
});
