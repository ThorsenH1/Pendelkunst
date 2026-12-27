import { PAPER, releaseFromPaper, VOLUME } from './physics';
import { renderOnePoint, renderPointsHighRes } from './painter';
import { Painting } from './simulation';
import type { PaintPoint, SimulationSettings, SimulationState } from './types';
import type { makeStudio, View } from './studio/scene';

type Studio = ReturnType<typeof makeStudio>;

function sheet(size: number) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c.getContext('2d')!;
}

/** One player owns a print-resolution sheet, a cheaper live texture and a clock.
 * Preview, camera and recording are deliberately absent from the stored artwork. */
export function createPlayer(
  canvas: HTMLCanvasElement,
  flat: HTMLCanvasElement,
  initial: SimulationSettings,
  points: { current: PaintPoint[] },
  status: HTMLElement,
  onDone: () => void,
  onReady: (webgl: boolean) => void,
  onSpill: (outside: boolean) => void,
) {
  const paint = sheet(3072), display = sheet(1536);
  let studio: Studio | undefined, run: Painting | null = null, sample: Painting | null = null;
  let state: SimulationState = 'idle', settings = initial, view: View = 'studio';
  let layer = 0, last = 0, frame = 0, width = 0, height = 0, revision = 0;
  let dirty = true, disposed = false, placing = false, previewTimer = 0;

  function blank(ctx: CanvasRenderingContext2D) {
    renderPointsHighRes(ctx, [], ctx.canvas.width, settings.symmetry, settings.backgroundColor, settings.paperTexture);
  }

  function syncSheet() {
    display.drawImage(paint.canvas, 0, 0, display.canvas.width, display.canvas.height);
    dirty = true;
  }

  function mark(p: PaintPoint) {
    renderOnePoint(paint, p, paint.canvas.width, settings.symmetry);
    renderOnePoint(display, p, display.canvas.width, settings.symmetry);
    points.current.push(p);
    dirty = true;
  }

  function draw() {
    const current = state === 'idle' ? sample : run;
    if (studio) {
      studio.draw(settings, current, view, state === 'done', dirty);
    } else {
      const ctx = flat.getContext('2d')!;
      const side = Math.round(Math.min(flat.width * 0.92, flat.height * 0.77));
      ctx.clearRect(0,0,flat.width,flat.height);
      ctx.drawImage(display.canvas, (flat.width-side)/2, (flat.height-side)/2, side, side);
    }
    dirty = false;
    if (run) {
      const seconds = Math.floor(run.time);
      const time = [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
      const text = time + '   ·   ' + (run.fill * VOLUME * 1000).toFixed(2).replace('.', ',') + ' l';
      if (status.textContent !== text) status.textContent = text;
    }
  }

  function animate(now: number) {
    frame = 0;
    if (disposed || document.hidden) return;
    if (state === 'running' && run) {
      if (last) run.advance(Math.min(0.5, (now-last) / 1000), settings, mark);
      last = now;
      if (run.done) {
        state = 'done';
        onDone();
      } else requestFrame();
    }
    draw();
  }

  function requestFrame() {
    if (!frame && !disposed) frame = requestAnimationFrame(animate);
  }

  function visibility() {
    last = 0;
    cancelAnimationFrame(frame);
    frame = 0;
    if (!document.hidden) requestFrame();
  }

  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    if (studio) studio.resize(width, height);
    else {
      flat.width = Math.round(width * Math.min(2, devicePixelRatio));
      flat.height = Math.round(height * Math.min(2, devicePixelRatio));
    }
    requestFrame();
  }

  function fallback() {
    if (disposed) return;
    studio?.dispose();
    studio = undefined;
    onReady(false);
    resize();
  }

  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  document.addEventListener('visibilitychange', visibility);
  canvas.addEventListener('webglcontextlost', fallback);
  import('./studio/scene').then(({ makeStudio }) => {
    if (disposed) return;
    studio = makeStudio(canvas, display.canvas, requestFrame);
    dirty = true;
    resize();
    onReady(true);
  }).catch(fallback);

  function preview() {
    // A still from a real run, on the display texture only. Starting or
    // undoing a layer never commits the sample to the painting.
    if (disposed || state !== 'idle' || placing) return;
    sample = new Painting(settings);
    const seconds = Math.min(17.58, 95 / settings.paint.holes.length);
    let count = 0, outside = 0;
    sample.advance(seconds / settings.speed, settings, p => {
      count++;
      if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) outside++;
      renderOnePoint(display, p, display.canvas.width, settings.symmetry);
    });
    onSpill(outside > count * 0.02);
    dirty = true;
    requestFrame();
  }

  function update(next: SimulationSettings, nextState: SimulationState, nextView: View, restoring: boolean) {
    const previous = state;
    const { backgroundColor: background, paperTexture: grain } = settings;
    const refresh = next !== settings || nextState !== state;
    settings = next;
    state = nextState;
    if (nextView !== view) studio?.resetCamera();
    view = nextView;
    if (previous !== state) last = 0;
    // Undo and gallery load replace the points before this effect runs. Never
    // flush the discarded layer's airborne drops into the restored image.
    if (restoring) {
      sample = run = null;
      clearTimeout(previewTimer);
    } else if (state === 'idle' && refresh) {
      revision++;
      run = sample = null;
      points.current = [];
      layer = 0;
      if (previous !== state || next.backgroundColor !== background || next.paperTexture !== grain) blank(paint);
      syncSheet();
      clearTimeout(previewTimer);
      previewTimer = window.setTimeout(preview, 100);
    } else if (state === 'running' && (previous === 'idle' || previous === 'done')) {
      revision++;
      sample = null;
      run = new Painting(settings, ++layer, points.current.length);
      syncSheet();
    } else if (state === 'done' && run && !run.done) {
      run.finish(settings, mark);
    }
    requestFrame();
  }

  async function restore(image: Blob) {
    const id = ++revision;
    const bitmap = await createImageBitmap(image);
    if (!disposed && revision === id) {
      paint.drawImage(bitmap, 0, 0, paint.canvas.width, paint.canvas.height);
      syncSheet();
      run = null;
      requestFrame();
    }
    bitmap.close();
  }

  function place(x: number, y: number) {
    const side = Math.min(width * 0.92, height * 0.77);
    const p = studio ? studio.pick(x,y) : { x: (x-0.5)*width/side*PAPER, z: (y-0.5)*height/side*PAPER };
    if (!p || !studio && Math.max(Math.abs(p.x),Math.abs(p.z)) > PAPER/2) return;
    placing = true;
    return releaseFromPaper(p.x, p.z);
  }

  function rotate(dx: number, dy: number) {
    studio?.rotate(dx,dy);
    requestFrame();
  }

  function releasePointer() {
    if (placing) {
      placing = false;
      clearTimeout(previewTimer);
      previewTimer = window.setTimeout(preview, 550);
    }
  }

  function dispose() {
    disposed = true;
    clearTimeout(previewTimer);
    cancelAnimationFrame(frame);
    observer.disconnect();
    document.removeEventListener('visibilitychange', visibility);
    canvas.removeEventListener('webglcontextlost', fallback);
    studio?.dispose();
  }

  blank(paint);
  syncSheet();
  previewTimer = window.setTimeout(preview, 100);
  return { sheet: paint.canvas, update, restore, rotate, place, releasePointer, dispose };
}
