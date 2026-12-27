import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBucket } from './bucket';
import { createJets } from './jets';
import { makeSurfaces } from './surfaces';
import { calcCanvasOffset, outlet, PAPER, release, worldPosition, CLEARANCE, OUTLET } from '../physics';
import type { Painting } from '../simulation';
import type { SimulationSettings } from '../types';

export type View = 'studio' | 'close' | 'above';

export function makeStudio(canvas: HTMLCanvasElement, source: HTMLCanvasElement, repaint: () => void) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false });
  if (!gl) throw new Error('WebGL 2 er utilgjengelig');
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.setClearColor(0x393c40);

  const scene = new THREE.Scene();
  const lens = new THREE.PerspectiveCamera(34, 1, 0.025, 35);
  const top = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  top.position.set(0, 4, 0);
  top.up.set(0,0,-1);
  top.lookAt(0,0,0);
  let camera: THREE.Camera = lens;
  let aspect = 1, turn = 0, elevation = 0;
  let disposed = false;
  const invalidate = () => { if (!disposed) repaint(); };
  const surfaces = makeSurfaces(source, invalidate);
  const bucket = createBucket(), jets = createJets();
  // A fixed swivel and hanger stay visible for short strings and tall screens.
  const swivel = new THREE.Mesh(mergeGeometries([
    new THREE.TorusGeometry(0.016, 0.0038, 10, 30).translate(0, 0.015, 0),
    new THREE.CylinderGeometry(0.012, 0.012, 0.029, 14).translate(0, 0.046, 0),
    new THREE.CylinderGeometry(0.016, 0.016, 0.006, 6).translate(0, 0.064, 0),
    new THREE.CylinderGeometry(0.005, 0.005, 5, 12).translate(0, 2.56, 0),
  ]), new THREE.MeshStandardMaterial({ color: 0x767878, roughness: 0.29, metalness: 0.84 }));
  const key = new THREE.DirectionalLight(0xfff1dd, 2.15);
  key.position.set(-3.6, 5, -1.9);
  const fill = new THREE.HemisphereLight(0xe3edff, 0xfff9f2, 0.64);
  scene.add(surfaces.floor, surfaces.paper, bucket.group, swivel, jets.group, key, fill);

  const env = new HDRLoader().load('/studio/artist_workshop_1k.hdr', texture => {
    if (disposed) { texture.dispose(); return; }
    texture.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = texture;
    scene.environmentIntensity = 0.94;
    scene.environmentRotation.y = -0.45;
    invalidate();
  });
  const ray = new THREE.Raycaster(), up = new THREE.Vector3(0,1,0);
  const plane = new THREE.Plane(up, 0);
  const aim = new THREE.Vector3(), eye = new THREE.Vector3();

  function resize(width: number, height: number) {
    if (!width || !height) return;
    aspect = width / height;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(2400000 / (width*height))));
    renderer.setSize(width, height, false);
    lens.aspect = aspect;
    lens.updateProjectionMatrix();
    const edge = PAPER / 2 / Math.min(0.92 * aspect, 0.77);
    top.left = -edge * aspect; top.right = -top.left;
    top.top = edge; top.bottom = -edge;
    top.updateProjectionMatrix();
  }

  function frame(view: View, pos: THREE.Vector3) {
    if (view === 'above') {
      camera = top;
      return;
    }
    camera = lens;
    const close = view === 'close';
    const az = turn + (close ? -0.31 : 0.155);
    const el = THREE.MathUtils.clamp(elevation + (close ? 0.52 : aspect < 0.93 ? 1.04 : 0.79), 0.32, 1.43);
    eye.set(Math.sin(az)*Math.cos(el), Math.sin(el), Math.cos(az)*Math.cos(el));
    let distance = 0;
    if (close) {
      aim.copy(pos);
      aim.y *= 0.72;
      distance = Math.max(1.14, 0.61 / aspect, pos.y * 3.3);
    } else {
      // Fit the four perspective-projected corners, retaining the places for
      // the camera switch and transport bar on portrait as well as landscape.
      aim.set(0, 0.025, 0.11);
      const tan = Math.tan(lens.fov * Math.PI / 360);
      for (const x of [-0.9, 0.9]) for (const z of [-0.9, 0.9]) {
        const d = x*Math.sin(az)+(z-aim.z)*Math.cos(az);
        const h = x*Math.cos(az)-(z-aim.z)*Math.sin(az);
        const v = -aim.y*Math.cos(el)-d*Math.sin(el);
        const depth = d*Math.cos(el)-aim.y*Math.sin(el);
        distance = Math.max(distance, depth + Math.max(Math.abs(h)/(aspect*.91), Math.abs(v)/.75) / tan);
      }
    }
    lens.position.copy(aim).addScaledVector(eye, distance);
    lens.lookAt(aim);
  }

  function draw(s: SimulationSettings, run: Painting | null, view: View, finished: boolean, dirty: boolean) {
    const { stringLength: L } = s.pendulum;
    const t = run?.time ?? 0;
    const { r } = run?.bob ?? release(s);
    const p = worldPosition(r, L);
    const pos = surfaces.common.bob.value.set(p.x,p.y,p.z);
    const { ox, oy } = calcCanvasOffset(t, s.canvasMotion);
    const move = view !== 'above' && !finished;
    surfaces.common.centre.value.set(move ? -ox * PAPER : 0, move ? -oy * PAPER : 0);
    surfaces.paper.position.set(surfaces.common.centre.value.x,0,surfaces.common.centre.value.y);
    surfaces.common.overhead.value = view === 'above';
    surfaces.common.pivot.value = L + CLEARANCE + OUTLET;
    surfaces.ground.set(s.backgroundColor);
    surfaces.floor.visible = view !== 'above';
    if (dirty) surfaces.art.needsUpdate = true;
    const rig = !finished && s.showRig !== false && view !== 'above';
    surfaces.common.rig.value = bucket.group.visible = swivel.visible = rig;
    swivel.position.y = surfaces.common.pivot.value;
    jets.group.visible = rig && !!run;
    if (rig) {
      const holes = s.paint.holes.map(h => outlet(h, s.paint.baseThickness));
      bucket.group.position.copy(pos);
      bucket.group.quaternion.setFromUnitVectors(up, new THREE.Vector3(-r.x,-r.y,-r.z).normalize());
      bucket.update(L, run?.fill ?? s.paint.bucketCapacity / 100, t, holes);
      if (run) jets.update(run, L, holes);
    }
    frame(view === 'close' && !rig ? 'studio' : view, pos);
    renderer.render(scene, camera);
  }

  function pick(x: number, y: number) {
    ray.setFromCamera(new THREE.Vector2(2*x-1, 1-2*y), camera);
    const p = ray.ray.intersectPlane(plane, new THREE.Vector3());
    return p && Math.abs(p.x - surfaces.paper.position.x) <= PAPER/2 &&
      Math.abs(p.z - surfaces.paper.position.z) <= PAPER/2 ? p : null;
  }

  function rotate(dx: number, dy: number) {
    turn -= dx * 0.006;
    elevation = THREE.MathUtils.clamp(elevation + dy * 0.005, -0.52, 0.72);
  }

  function resetCamera() { turn = elevation = 0; }

  function dispose() {
    disposed = true;
    bucket.dispose();
    swivel.geometry.dispose();
    swivel.material.dispose();
    surfaces.dispose();
    jets.dispose();
    env.dispose();
    renderer.dispose();
  }
  return { draw, resize, pick, rotate, resetCamera, dispose };
}
