import * as THREE from 'three';
import { emit, G, inFlight, STEP, type Outlet, type Vector } from '../physics';
import type { Painting } from '../simulation';

// One instanced draw for the continuous jets and one for droplets. The surface
// follows the paint already in the air, NOT the predicted path of a new drop.
export function createJets() {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ roughness: 0.21 });
  const tubes = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 9, 1, true), material, 1200);
  const beads = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 9, 6), material, 1350);
  group.add(tubes, beads);
  tubes.frustumCulled = beads.frustumCulled = false;
  const matrix = new THREE.Matrix4(), up = new THREE.Vector3(0,1,0);
  const centre = new THREE.Vector3(), direction = new THREE.Vector3(), size = new THREE.Vector3();
  const q = new THREE.Quaternion(), color = new THREE.Color();

  function bead(p: Vector, radius: number) {
    if (beads.count >= beads.instanceMatrix.count) return;
    matrix.makeScale(radius, radius, radius).setPosition(p.x, p.y, p.z);
    beads.setMatrixAt(beads.count, matrix);
    beads.setColorAt(beads.count++, color);
  }

  function connect(a: Vector, b: Vector, r: number) {
    if (tubes.count >= tubes.instanceMatrix.count) return;
    direction.set(b.x-a.x, b.y-a.y, b.z-a.z);
    const length = direction.length();
    if (!length || length > 0.11) return;
    centre.set(a.x,a.y,a.z).addScaledVector(direction, 0.5);
    q.setFromUnitVectors(up, direction.normalize());
    matrix.compose(centre, q, size.set(r, length + r * 0.4, r));
    tubes.setMatrixAt(tubes.count, matrix);
    tubes.setColorAt(tubes.count++, color);
  }

  function update(run: Painting, length: number, holes: Outlet[]) {
    tubes.count = beads.count = 0;
    run.jets.forEach((stream, i) => {
      let prev = run.landed[i]?.hit;
      let born = run.landed[i]?.born ?? -1;
      for (const d of stream) {
        const age = run.time - d.born;
        const p = inFlight(d, age);
        const r = d.radius * Math.sqrt(d.exit / (d.exit + G * age));
        color.set(d.settings.paint.holes[i].color);
        if (prev && Math.abs(d.born - born - STEP) < 1e-7) connect(prev, p, r);
        bead(p, Math.max(r, d.radius * 0.48));
        prev = p;
        born = d.born;
      }
      if (prev && run.time - born < STEP * 1.5) {
        connect(prev, emit(run.bob, length, holes[i], 0).origin, holes[i].radius);
      }
    });
    for (const d of run.splashes) {
      color.set(d.settings.paint.holes[d.hole].color);
      bead(inFlight(d, run.time - d.born), d.radius);
    }
    for (const mesh of [tubes, beads]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  function dispose() {
    for (const mesh of [tubes, beads]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    material.dispose();
  }
  return { group, update, dispose };
}
