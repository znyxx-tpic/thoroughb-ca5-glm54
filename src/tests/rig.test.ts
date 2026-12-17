import { describe, expect, it } from 'vitest';
import { Color, Quaternion, Raycaster, Vector3, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import { installCanvasMock } from './support/canvasMock';
import { Horse, MAX_TURN_RATE, type HorseInput } from '../horse/horse';
import { COAT_PRESETS } from '../horse/materials';
import { WITHERS_HEIGHT } from '../horse/anatomy';

// Builds the real procedural rig (textures + geometry) without any GL context.
installCanvasMock();

const DT = 1 / 60;
const IDLE: HorseInput = { targetSpeed: 0, turn: 0, graze: false };

function worldPosition(object: Object3D): Vector3 {
  return object.getWorldPosition(new Vector3());
}

/** Axis-aligned bounds of all mesh vertices under `root`, in world space. */
function worldBounds(root: Object3D): { min: Vector3; max: Vector3 } {
  root.updateMatrixWorld(true);
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  const vertex = new Vector3();
  root.traverse((child) => {
    const mesh = child as Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const position = mesh.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      min.min(vertex);
      max.max(vertex);
    }
  });
  return { min, max };
}

/** World-space direction of an object's local axis. */
function worldAxis(object: Object3D, axis: Vector3): Vector3 {
  return axis.clone().applyQuaternion(object.getWorldQuaternion(new Quaternion()));
}

function run(horse: Horse, frames: number, input: HorseInput): void {
  for (let i = 0; i < frames; i++) horse.update(DT, input);
}

describe('Horse rig smoke test', () => {
  it('carries the head at the end of the neck with the ears pointing up', () => {
    const horse = new Horse(COAT_PRESETS[0]);
    horse.update(DT, IDLE);
    const { rig } = horse;

    const head = worldPosition(rig.head);
    const torso = worldBounds(rig.torso);
    // The poll sits in front of the chest at roughly withers height.
    expect(head.x).toBeGreaterThan(torso.max.x);
    expect(head.y).toBeGreaterThan(WITHERS_HEIGHT - 0.05);

    const muzzle = worldPosition(rig.head.getObjectByName('muzzle')!);
    // Relaxed carriage: nose forward of the poll, between elbow and withers.
    expect(muzzle.x).toBeGreaterThan(head.x + 0.15);
    expect(muzzle.y).toBeGreaterThan(0.75);
    expect(muzzle.y).toBeLessThan(WITHERS_HEIGHT - 0.25);

    const ear = worldAxis(rig.earRight, new Vector3(0, 1, 0));
    expect(ear.y).toBeGreaterThan(0.3);
  });

  it('winds the closed head and hoof surfaces outwards (no see-through caps)', () => {
    const horse = new Horse(COAT_PRESETS[0]);
    const a = new Vector3();
    const b = new Vector3();
    const c = new Vector3();
    const centre = new Vector3();
    const face = new Vector3();
    const normal = new Vector3();
    const edgeU = new Vector3();
    const edgeV = new Vector3();
    for (const name of ['head', 'hoof']) {
      const mesh = horse.rig.root.getObjectByName(name) as Mesh;
      const geometry = mesh.geometry;
      const position = geometry.getAttribute('position');
      const index = geometry.getIndex()!;
      centre.set(0, 0, 0);
      for (let i = 0; i < position.count; i++) centre.add(a.fromBufferAttribute(position, i));
      centre.multiplyScalar(1 / position.count);
      let outward = 0;
      for (let i = 0; i < index.count; i += 3) {
        a.fromBufferAttribute(position, index.getX(i));
        b.fromBufferAttribute(position, index.getX(i + 1));
        c.fromBufferAttribute(position, index.getX(i + 2));
        face.copy(a).add(b).add(c).multiplyScalar(1 / 3).sub(centre);
        normal.crossVectors(edgeU.subVectors(b, a), edgeV.subVectors(c, a));
        if (normal.dot(face) > 0) outward += 1;
      }
      const triangles = index.count / 3;
      // Convex parts: every face (including the end caps) must face away from
      // the centre, otherwise the cap is culled and shows a hole.
      expect(outward / triangles).toBeGreaterThan(0.98);
    }
  });

  it('drapes the mane outside the neck surface (visible from the side)', () => {
    const horse = new Horse(COAT_PRESETS[0]);
    horse.update(DT, IDLE);
    const { rig } = horse;
    rig.root.updateMatrixWorld(true);

    const ribbons: Object3D[] = [];
    rig.root.traverse((child) => {
      if (child.name === 'mane') ribbons.push(child);
    });
    expect(ribbons.length).toBe(4);

    // A hair vertex is visible when at least one side/front/top view reaches it
    // before any other surface (the far-side ribbon is naturally hidden from
    // the opposite side, so a single fixed view would under-count).
    const raycaster = new Raycaster();
    const vertex = new Vector3();
    const origin = new Vector3();
    const direction = new Vector3();
    const views = [
      [0, 0.2, 3],
      [0, 0.2, -3],
      [1.5, 1.5, 0],
      [-1.5, 1.5, 0],
    ];
    let visible = 0;
    let total = 0;
    for (const ribbon of ribbons) {
      const mesh = ribbon as Mesh;
      const position = mesh.geometry.getAttribute('position');
      for (let i = 0; i < position.count; i += 2) {
        vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
        total += 1;
        const seen = views.some((offset) => {
          origin.set(vertex.x + offset[0], vertex.y + offset[1], vertex.z + offset[2]);
          direction.copy(vertex).sub(origin).normalize();
          raycaster.set(origin, direction);
          const first = raycaster.intersectObjects(rig.pickables, false)[0];
          return first !== undefined && Math.abs(first.distance - origin.distanceTo(vertex)) < 0.02;
        });
        if (seen) visible += 1;
      }
    }
    expect(visible / total).toBeGreaterThan(0.75);
  });

  it('lets the tail hang down behind the rump', () => {
    const horse = new Horse(COAT_PRESETS[0]);
    horse.update(DT, IDLE);
    const tail = worldBounds(horse.rig.tail[0]);
    const root = worldPosition(horse.rig.tail[0]);

    expect(tail.min.y).toBeLessThan(0.8); // hair reaches below the hocks
    expect(tail.min.y).toBeGreaterThan(0.2); // ... but not the ground
    expect(tail.min.x).toBeGreaterThan(root.x - 0.35); // hangs down, not streaming back
    expect(tail.max.x).toBeLessThan(root.x + 0.15); // ... and never forward into the thigh
  });

  it('grazes with the muzzle on the ground and the ears upright', () => {
    const horse = new Horse(COAT_PRESETS[0]);
    run(horse, 180, { targetSpeed: 0, turn: 0, graze: true });
    const muzzle = worldPosition(horse.rig.head.getObjectByName('muzzle')!);
    expect(muzzle.y).toBeLessThan(0.12);
    expect(muzzle.y).toBeGreaterThan(-0.05);
    expect(muzzle.x).toBeGreaterThan(0.5);

    const ear = worldAxis(horse.rig.earRight, new Vector3(0, 1, 0));
    expect(ear.y).toBeGreaterThan(0.2);
  });

  it('keeps every transform finite while galloping and turning inside the paddock', () => {
    const horse = new Horse(COAT_PRESETS[0]);
    const gallop: HorseInput = { targetSpeed: 9, turn: 0.6, graze: false };
    run(horse, 900, gallop);
    const snapshot = horse.update(DT, gallop);

    expect(snapshot.gait).toBe('gallop');
    expect(snapshot.speed).toBeCloseTo(9, 1);
    expect(snapshot.position.length()).toBeLessThanOrEqual(18.5 + 1e-6);
    expect(Math.abs(snapshot.heading)).toBeGreaterThan(0.5);

    horse.rig.root.updateMatrixWorld(true);
    const elements: number[] = [];
    horse.rig.root.traverse((child) => elements.push(...child.matrixWorld.elements));
    expect(elements.every(Number.isFinite)).toBe(true);
  });

  it('bends along the fence no faster than a ridden turn and keeps galloping', () => {
    const horse = new Horse(COAT_PRESETS[0]);
    const gallop: HorseInput = { targetSpeed: 11, turn: 0, graze: false };
    let previousHeading = 0;
    let maxHeadingStep = 0;
    let minSpeedAtTheFence = Infinity;
    let reachedFence = false;
    let snapshot = horse.update(DT, gallop);
    for (let i = 0; i < 60 * 12; i++) {
      snapshot = horse.update(DT, gallop);
      maxHeadingStep = Math.max(maxHeadingStep, Math.abs(snapshot.heading - previousHeading));
      previousHeading = snapshot.heading;
      if (snapshot.position.length() > 18.4) {
        reachedFence = true;
        minSpeedAtTheFence = Math.min(minSpeedAtTheFence, snapshot.speed);
      }
    }
    // Head-on into the fence: the heading swings round at most at the turn rate
    // and the horse slows while deflecting instead of pivoting on the spot.
    expect(reachedFence).toBe(true);
    expect(maxHeadingStep).toBeLessThanOrEqual(MAX_TURN_RATE * DT + 1e-9);
    // Slows down clearly (measured: ≈6.7 m/s) while the heading swings round.
    expect(minSpeedAtTheFence).toBeLessThan(0.7 * 11);
    // Afterwards it keeps galloping along the fence, tangentially.
    expect(snapshot.gait).toBe('gallop');
    expect(snapshot.speed).toBeGreaterThan(9);
    expect(snapshot.position.length()).toBeLessThanOrEqual(18.5 + 1e-6);
    const radial = snapshot.position.clone().normalize();
    const forward = new Vector3(Math.cos(snapshot.heading), 0, -Math.sin(snapshot.heading));
    expect(Math.abs(radial.dot(forward))).toBeLessThan(0.1);
  });

  it('shares one turn-rate budget between the rein and the fence deflection', () => {
    const horse = new Horse(COAT_PRESETS[0]);
    const straight: HorseInput = { targetSpeed: 6.6, turn: 0, graze: false };
    let snapshot = horse.update(DT, straight);
    for (let i = 0; i < 60 * 6 && snapshot.position.length() < 18.4; i++) {
      snapshot = horse.update(DT, straight);
    }
    expect(snapshot.position.length()).toBeGreaterThan(18.3);
    // Hold the rein that pushes towards the fence: turning by +δ moves the
    // forward vector along (-sin h, 0, -cos h).
    const radial = snapshot.position.clone().normalize();
    const outward = new Vector3(-Math.sin(snapshot.heading), 0, -Math.cos(snapshot.heading));
    const intoFence: HorseInput = { targetSpeed: 6.6, turn: outward.dot(radial) > 0 ? -1 : 1, graze: false };
    let previous = snapshot.heading;
    let maxHeadingStep = 0;
    for (let i = 0; i < 60 * 3; i++) {
      snapshot = horse.update(DT, intoFence);
      maxHeadingStep = Math.max(maxHeadingStep, Math.abs(snapshot.heading - previous));
      previous = snapshot.heading;
    }
    expect(maxHeadingStep).toBeLessThanOrEqual(MAX_TURN_RATE * DT + 1e-9);
  });

  it('switches gait with speed and applies every coat preset', () => {
    const horse = new Horse(COAT_PRESETS[0]);
    const muzzle = horse.rig.head.getObjectByName('muzzle')! as Mesh;
    const muzzleMaterial = muzzle.material as MeshStandardMaterial;
    for (const preset of COAT_PRESETS) {
      horse.setCoat(preset);
      expect(muzzleMaterial.color.getHexString()).toBe(new Color(preset.muzzle).getHexString());
    }
    run(horse, 240, { targetSpeed: 3.2, turn: 0, graze: false });
    expect(horse.currentGait).toBe('trot');
    run(horse, 240, { targetSpeed: 0, turn: 0, graze: false });
    expect(horse.currentGait).toBe('idle');
  });
});
