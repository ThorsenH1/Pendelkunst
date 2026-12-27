import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../painter';

interface Outlet {
  x: number;
  z: number;
  radius: number;
  color: string;
}

// Profiles and fittings are dimensioned in mm. The group and all inputs use metres.
const MM = 0.001;
const TAU = Math.PI * 2;
const STEPS = 96;
const CORD_START = 0.225;
const TWIST = 0.019;

function lathe(profile: number[][], segments = STEPS) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments, -Math.PI);
}

function tube(points: number[][], radius: number, steps: number) {
  const path = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  return new THREE.TubeGeometry(path, steps, radius, 10);
}

function texture(width: number, height: number, value: (x: number, y: number) => number) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const v = Math.min(255, Math.max(0, value(i % width, Math.floor(i / width))));
    data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = v;
    data[4 * i + 3] = 255;
  }
  const map = new THREE.DataTexture(data, width, height);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  return map;
}

function zincTexture() {
  // Brushing runs around the bucket. Rough, irregular zinc patches break up the
  // reflected windows without changing the silhouette or swimming as it moves.
  const random = mulberry32(174);
  const grain = Float32Array.from({ length: 256 }, () => random() * 24);
  return texture(768, 256, (x, y) => {
    const edges = x + 2 * Math.sin(y * 0.85 + x / 13);
    const fleck = Math.sin(edges * 0.4 + y * 0.23) + Math.sin(edges * 0.27 - y * 0.5);
    return 180 + grain[y] + random() * 40 + Math.sign(fleck) * 12 + 9 * Math.sin(x / 11 + y / 9);
  });
}

// From under the folded foot, up over the two stiffening beads and rolled lip,
// then down the inside. The third coordinate approximates cavity occlusion.
const SHELL = [
  [0, -77, 0.5], [77, -77, 0.55], [77.2, -79, 0.7], [78, -80], [80, -80],
  [81, -79], [81, -75], [80.5, -74, 0.6], [80.8, -73], [82, -63],
  [82.4, -60, 0.7], [83, -59], [84.3, -58], [84.7, -56], [83.3, -54],
  [83.2, -53, 0.8], [83.5, -50], [93.9, 38], [94.1, 40, 0.72],
  [95, 41], [96.6, 42], [96.8, 44], [95.4, 45.5], [94.9, 46.5, 0.85],
  [95.1, 48], [98.6, 78], [99.1, 83, 0.62], [99.2, 84, 0.48],
  [101, 84.5, 0.7], [102.3, 86], [102.4, 87.8], [101.5, 89.4], [100, 90],
  [98.7, 89.6], [97.8, 88.4], [97.5, 86.2], [97.3, 84, 0.78], [96, 73, 0.68],
  [92, 39, 0.45], [83, -37.5, 0.23], [78.6, -75, 0.12], [77, -76, 0.09],
  [65, -76, 0.14], [0, -76, 0.18],
];

function shell() {
  const g = lathe(SHELL);
  const uv = g.getAttribute('uv');
  const color = new THREE.BufferAttribute(new Float32Array(uv.count * 3), 3);
  for (let i = 0; i < uv.count; i++) {
    const [, y, shade = 1] = SHELL[i % SHELL.length];
    uv.setY(i, (y + 80) / 170);
    color.setXYZ(i, shade, shade, shade);
  }
  g.setAttribute('color', color);
  return g.scale(MM, MM, MM);
}

function hardware() {
  const parts: THREE.BufferGeometry[] = [
    tube([[-108, 62, -7], [-107, 104, -4], [-96, 141, -1], [-73, 174, 0],
      [-40, 196, 0], [-9, 202, 0], [0, 205, 0], [9, 202, 0], [40, 196, 0],
      [73, 174, 0], [96, 141, 1], [107, 104, 4], [108, 62, 7]], 2.1, 80),
  ];
  for (const side of [-1, 1]) {
    // Domed lug, pivot pin, curled end of the bail and retaining cap.
    parts.push(
      new THREE.SphereGeometry(1, 20, 12).scale(2.6, 17, 12).rotateZ(-0.117 * side).translate(98 * side, 61, 0),
      new THREE.CylinderGeometry(5, 5, 11, 24).rotateZ(Math.PI / 2).translate(104 * side, 62, 0),
      new THREE.TorusGeometry(7, 2.1, 8, 24).rotateY(Math.PI / 2).translate(108 * side, 62, 0),
      new THREE.SphereGeometry(1, 24, 12).scale(2.5, 6, 6).translate(111 * side, 62, 0),
    );
  }
  return mergeGeometries(parts).rotateY(-0.38).scale(MM, MM, MM);
}

function knot() {
  const loop = tube([[0, 229, 0], [0, 218, -4], [0, 205, -6], [0, 200, 0],
    [0, 205, 6], [0, 220, 4], [4, 231, 1], [6, 240, -1]], 3.1, 40);
  const wrap = tube(Array.from({ length: 37 }, (_, i) => {
    const a = TAU * i / 12;
    return [5.6 * Math.sin(a), 219 + i * 0.45, 5.6 * Math.cos(a)];
  }), 2.85, 80);
  for (const part of [loop, wrap]) {
    const uv = part.getAttribute('uv');
    const turns = part.parameters.path.getLength() * MM / TWIST;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i) * turns);
  }
  const end = new THREE.SphereGeometry(3, 10, 6).translate(6, 240, -1);
  const tuck = new THREE.SphereGeometry(2.85, 10, 6).translate(0, 235.2, 5.6);
  return mergeGeometries([loop, wrap, end, tuck]).rotateY(-0.38).scale(MM, MM, MM);
}

// Thin, convex ribbons follow the same cross-section as the steel, including
// the turn over the lip. A bead of paint collects at the rounded lower tip.
function runs() {
  const vertices: number[] = [];
  const triangles: number[] = [];
  for (const [angle, end, width] of [[-0.48, -25, 3.4], [-0.405, 57, 1.6],
    [-0.58, 41, 2.1], [0.74, 12, 1.5], [2.8, -9, 2.5], [-2, 50, 1.4]]) {
    const path: number[][] = [];
    for (let j = 16; j <= 37; j++) {
      const [r0, y0] = SHELL[j];
      const [r1, y1] = SHELL[j + 1];
      const n = Math.max(1, Math.ceil((y1 - y0) / 0.85));
      for (let k = 0; k < n; k++) {
        const y = y0 + (y1 - y0) * k / n;
        if (y >= end) path.push([r0 + (r1 - r0) * k / n, y]);
      }
    }
    for (let j = 0; j < path.length; j++) {
      const [r, y] = path[j];
      const [r0, y0] = path[Math.max(0, j - 1)];
      const [r1, y1] = path[Math.min(path.length - 1, j + 1)];
      const d = Math.hypot(r1 - r0, y1 - y0);
      const bulge = Math.exp(-(((y - end - 4) / 3) ** 2));
      const halfWidth = width * (0.7 + 0.67 * bulge + 1.9 * Math.exp((y - 90) / 9)
        + 0.09 * Math.sin(0.33 * y + angle)) * Math.min(1, Math.sqrt(j / 2.5));
      for (let i = 0; i <= 6; i++) {
        const u = i / 3 - 1;
        const h = 0.08 + Math.sqrt(1 - u * u) * (0.5 + bulge * 0.8) * Math.min(1, j / 2);
        const a = angle + (halfWidth * u + 0.56 * Math.sin(y / 9 + angle)) / r;
        const radius = r + h * (y1 - y0) / d;
        const index = vertices.length / 3;
        vertices.push(radius * Math.sin(a), y - h * (r1 - r0) / d, radius * Math.cos(a));
        if (j && i) triangles.push(index - 8, index - 7, index, index - 8, index, index - 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  g.setIndex(triangles);
  g.computeVertexNormals();
  const specks = [g];
  const random = mulberry32(597);
  for (let i = 0; i < 22; i++) {
    const a = (i % 3 ? -0.47 : 0.74) + (random() - 0.5) * 0.52;
    const y = random() > 0.5 ? 50 + 29 * random() : -19 + 54 * random();
    const r = y > 48 ? 95.1 + (y - 48) * 3.5 / 30 : 83.5 + (y + 50) * 10.4 / 88;
    const w = 0.35 + 1.35 * random() ** 3;
    specks.push(new THREE.SphereGeometry(1, 8, 5).deleteAttribute('uv')
      .scale(w, w * (1 + 0.65 * random()), 0.34).rotateX(0.117).rotateY(a)
      .translate(r * Math.sin(a), y, r * Math.cos(a)));
  }
  return mergeGeometries(specks).scale(MM, MM, MM);
}

function liquidSurface() {
  const g = new THREE.RingGeometry(0, 1, STEPS, 14).rotateX(-Math.PI / 2);
  const position = g.getAttribute('position');
  const normal = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  const color = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
  g.setAttribute('color', color);
  // Cluster rings at the meniscus, where the reflection bends up the wall.
  const profile = Array.from({ length: position.count }, (_, i) => {
    // Float32 positions on the outer ring can have length slightly above 1.
    const radius = Math.min(1, Math.hypot(position.getX(i), position.getZ(i)));
    const r = 1 - (1 - radius) ** 1.6;
    const k = radius ? r / radius : 0;
    const x = position.getX(i) * k, z = position.getZ(i) * k, edge = r ** 46;
    const ao = 1 - 0.38 * edge;
    color.setXYZ(i, ao, ao, ao);
    uv.setXY(i, (x + 1) / 2, (z + 1) / 2);
    return { x, z, edge };
  });
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 0.103);
  const side = 192;
  const pixels = new Uint8Array(side * side * 4);
  const map = new THREE.DataTexture(pixels, side, side);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = map.minFilter = THREE.LinearFilter;
  const material = new THREE.MeshPhysicalMaterial({
    map, vertexColors: true, roughness: 0.16, clearcoat: 0.42, clearcoatRoughness: 0.13,
  });
  const mesh = new THREE.Mesh(g, material);
  function tint(holes: Outlet[]) {
    // Bake pigment boundaries only when outlets change. A slight twist and
    // ripple keep the boundary between two colours from looking machined.
    const pigments = holes.map(h => new THREE.Color(h.color).getHex());
    for (let i = 0; i < side * side; i++) {
      const u = (i % side + 0.5) * 2 / side - 1;
      const v = (Math.floor(i / side) + 0.5) * 2 / side - 1;
      const turn = 0.38 * (u * u + v * v);
      const x = 0.08 * (u - v * turn + 0.026 * Math.sin(v * 13 + u * 4));
      const z = 0.08 * (v + u * turn + 0.041 * Math.cos(u * 9 - v * 3));
      let best = Infinity;
      let nearest = 0;
      for (let h = 0; h < holes.length; h++) {
        const d = (x - holes[h].x) ** 2 + (z - holes[h].z) ** 2;
        if (d < best) { best = d; nearest = h; }
      }
      const c = pigments[nearest];
      pixels[4 * i] = c >> 16;
      pixels[4 * i + 1] = c >> 8;
      pixels[4 * i + 2] = c;
      pixels[4 * i + 3] = 255;
    }
    map.needsUpdate = true;
  }
  function update(fill: number, time: number) {
    mesh.visible = fill > 0;
    if (!mesh.visible) return;
    mesh.position.y = -0.076 + 0.147 * fill;
    material.color.setScalar(0.32 + 0.68 * fill);
    const radius = 0.079 + 0.01735 * fill;
    const amplitude = Math.min(0.00086, 0.05 * fill);
    for (let i = 0; i < profile.length; i++) {
      const { x, z, edge } = profile[i];
      const a = x * 5 + z * 4 + time * 10;
      const b = z * 6 - x * 3 - time * 8;
      const wave = amplitude * (Math.sin(a) + 0.65 * Math.sin(b));
      position.setXYZ(i, x * radius, 0.0018 * edge + wave, z * radius);
      const da = Math.cos(a) * amplitude / radius;
      const db = Math.cos(b) * 0.65 * amplitude / radius;
      normal.setXYZ(i, -edge * x - 5 * da + 3 * db, 1, -edge * z - 4 * da - 6 * db);
    }
    position.needsUpdate = normal.needsUpdate = true;
  }
  return { mesh, map, tint, update };
}

export function createBucket() {
  const group = new THREE.Group();
  const zinc = zincTexture();
  const steel = new THREE.MeshStandardMaterial({
    color: 0xe1e3e6, vertexColors: true,
    map: zinc, roughnessMap: zinc, bumpMap: zinc, bumpScale: 0.00025,
    metalness: 0.84, roughness: 0.42,
  });
  const polished = new THREE.MeshStandardMaterial({ color: 0xc9cbce, metalness: 0.92, roughness: 0.24 });
  const random = mulberry32(981);
  const twist = texture(96, 96, (x, y) => {
    const phase = (x / 96 - y / 96) * TAU;
    return 130 + 92 * Math.abs(Math.sin(phase * 1.5)) + 9 * Math.sin(phase * 15) + 24 * random();
  });
  const cotton = new THREE.MeshStandardMaterial({
    map: twist, color: 0xc5ac86, bumpMap: twist, bumpScale: 0.001, roughness: 0.92,
  });
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.0033, 0.0033, 1, 12, 1, true), cotton);
  const stains = new THREE.Mesh(runs(), new THREE.MeshStandardMaterial({ roughness: 0.22 }));
  const liquid = liquidSurface();

  // The outlet radius is the inner radius. Both the paint face and the jet
  // originate at y = -90 mm, even when several diameters are used together.
  const outlets = new THREE.InstancedMesh(
    lathe([[1, -78], [1, -90], [1.2, -90], [1.3, -89], [1.4, -82], [2, -81], [2, -76]], 24),
    polished, 8,
  );
  const faces = new THREE.InstancedMesh(
    new THREE.CircleGeometry(1, 24).rotateX(Math.PI / 2).translate(0, -90, 0),
    new THREE.MeshStandardMaterial({ roughness: 0.19 }), 8,
  );
  outlets.count = faces.count = 0;
  group.add(new THREE.Mesh(shell(), steel), new THREE.Mesh(hardware(), polished),
    cord, new THREE.Mesh(knot(), cotton), stains, liquid.mesh, outlets, faces);
  for (const part of group.children) {
    part.castShadow = true;
    part.receiveShadow = true;
  }

  let previousLength = 0;
  let previous: Outlet[] = [];
  function update(length: number, fill: number, time: number, holes: Outlet[]) {
    if (length !== previousLength) {
      previousLength = length;
      cord.position.y = (length + CORD_START) / 2;
      cord.scale.y = length - CORD_START;
      const uv = cord.geometry.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setY(i, i < uv.count / 2 ? cord.scale.y / TWIST : 0);
      uv.needsUpdate = true;
    }
    if (holes.length !== previous.length || holes.some(({ x, z, color, radius }, i) =>
      x !== previous[i].x || z !== previous[i].z || color !== previous[i].color || radius !== previous[i].radius)) {
      previous = holes.map(h => ({ ...h }));
      outlets.count = faces.count = holes.length;
      const m = new THREE.Matrix4();
      holes.forEach(({ x, z, color, radius }, i) => {
        m.makeScale(radius, MM, radius).setPosition(x, 0, z);
        outlets.setMatrixAt(i, m);
        faces.setMatrixAt(i, m);
        faces.setColorAt(i, new THREE.Color(color));
      });
      outlets.instanceMatrix.needsUpdate = faces.instanceMatrix.needsUpdate = true;
      if (faces.instanceColor) faces.instanceColor.needsUpdate = true;
      outlets.computeBoundingSphere();
      faces.computeBoundingSphere();
      if (holes.length) {
        stains.material.color.set(holes[0].color);
        liquid.tint(holes);
      }
    }
    liquid.update(fill, time);
  }

  function dispose() {
    outlets.dispose();
    faces.dispose();
    for (const child of group.children) {
      if (child instanceof THREE.Mesh) child.geometry.dispose();
    }
    for (const m of [steel, polished, cotton, faces.material, stains.material, liquid.mesh.material]) m.dispose();
    zinc.dispose();
    twist.dispose();
    liquid.map.dispose();
    group.clear();
  }
  return { group, update, dispose };
}
