/**
 * Procedural horse model.
 *
 * Every mesh is generated from parametric profiles: a superellipse sweep for
 * the torso, tapered sweeps for neck, head, legs and tail, and alpha-textured
 * ribbons for mane and tail hair. The hierarchy mirrors the anatomy so the
 * poser can drive it directly.
 */

import {
  BufferGeometry,
  CatmullRomCurve3,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { LEGS, type LegSpec } from './anatomy';
import type { CoatMaterials } from './materials';

const Z_AXIS = new Vector3(0, 0, 1);
const DOWN = new Vector3(0, -1, 0);

export interface LegRig {
  readonly spec: LegSpec;
  readonly upper: Group;
  readonly lower: Group;
  readonly foot: Group;
  readonly upperMesh: Mesh;
  readonly lowerMesh: Mesh;
}

export interface HorseRig {
  readonly root: Group;
  readonly body: Group;
  readonly torso: Mesh;
  readonly neckBase: Group;
  readonly neckMid: Group;
  readonly head: Group;
  readonly earRight: Group;
  readonly earLeft: Group;
  readonly tail: Group[];
  readonly legs: LegRig[];
  readonly pickables: Mesh[];
  readonly bodyPivot: Vector3;
  dispose(): void;
}

interface SweepStation {
  position: Vector3;
  /** Radius along the in-plane "up" axis of the sweep. */
  ry: number;
  /** Radius along the lateral (z) axis. */
  rz: number;
  exponent?: number;
}

interface SweepOptions {
  radialSegments?: number;
  capStart?: boolean;
  capEnd?: boolean;
  uvLength?: number;
}

/** Catmull-Rom interpolation of a 1D profile given [t, value] control points. */
function profileValue(points: readonly [number, number][], t: number): number {
  if (t <= points[0][0]) return points[0][1];
  const last = points[points.length - 1];
  if (t >= last[0]) return last[1];

  let index = 0;
  while (index < points.length - 2 && t > points[index + 1][0]) index++;

  const p0 = points[Math.max(0, index - 1)];
  const p1 = points[index];
  const p2 = points[index + 1];
  const p3 = points[Math.min(points.length - 1, index + 2)];

  const span = p2[0] - p1[0];
  const u = (t - p1[0]) / span;
  const u2 = u * u;
  const u3 = u2 * u;

  return (
    0.5 *
    ((2 * p1[1]) +
      (-p0[1] + p2[1]) * u +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * u2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * u3)
  );
}

function superellipse(cos: number, sin: number, exponent: number): [number, number] {
  const power = 2 / exponent;
  return [
    Math.sign(cos) * Math.pow(Math.abs(cos), power),
    Math.sign(sin) * Math.pow(Math.abs(sin), power),
  ];
}

/**
 * Sweep a superellipse cross-section along a polyline of stations.
 * The lateral axis is always z, which keeps the frame stable for all shapes
 * that live in the sagittal plane (torso, neck, head, legs).
 */
function sweepGeometry(stations: SweepStation[], options: SweepOptions = {}): BufferGeometry {
  const radial = options.radialSegments ?? 20;
  const capStart = options.capStart ?? true;
  const capEnd = options.capEnd ?? true;
  const uvLength = options.uvLength ?? 1;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const count = stations.length;

  for (let i = 0; i < count; i++) {
    const station = stations[i];
    const previous = stations[Math.max(0, i - 1)].position;
    const next = stations[Math.min(count - 1, i + 1)].position;
    const tangent = new Vector3().subVectors(next, previous);
    if (tangent.lengthSq() < 1e-12) tangent.set(0, -1, 0);
    tangent.normalize();

    // up = z x tangent, always perpendicular to both.
    const up = new Vector3().crossVectors(Z_AXIS, tangent).normalize();
    const exponent = station.exponent ?? 2.05;

    for (let j = 0; j <= radial; j++) {
      const theta = (j / radial) * Math.PI * 2;
      const [c, s] = superellipse(Math.cos(theta), Math.sin(theta), exponent);
      positions.push(
        station.position.x + up.x * s * station.ry,
        station.position.y + up.y * s * station.ry,
        station.position.z + c * station.rz,
      );
      uvs.push((i / (count - 1)) * uvLength, j / radial);
    }
  }

  const row = radial + 1;
  for (let i = 0; i < count - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * row + j;
      const b = a + row;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  const geometry = new BufferGeometry();
  const indexOffset = positions.length / 3;

  if (capStart) {
    const center = stations[0].position;
    positions.push(center.x, center.y, center.z);
    uvs.push(0, 0.5);
    for (let j = 0; j < radial; j++) {
      indices.push(indexOffset, j, j + 1);
    }
  }
  if (capEnd) {
    const center = stations[count - 1].position;
    positions.push(center.x, center.y, center.z);
    uvs.push(uvLength, 0.5);
    const base = (count - 1) * row;
    const centerIndex = positions.length / 3 - 1;
    for (let j = 0; j < radial; j++) {
      indices.push(centerIndex, base + j + 1, base + j);
    }
  }

  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  orientOutward(geometry, centroid(geometry));
  return geometry;
}

function centroid(geometry: BufferGeometry): Vector3 {
  const position = geometry.getAttribute('position');
  const center = new Vector3();
  for (let i = 0; i < position.count; i++) {
    center.add(new Vector3().fromBufferAttribute(position, i));
  }
  return center.multiplyScalar(1 / Math.max(1, position.count));
}

/** Flip the triangle winding if the normals point inwards. */
function orientOutward(geometry: BufferGeometry, center: Vector3): void {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  if (!normal) return;
  let score = 0;
  const v = new Vector3();
  const n = new Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i).sub(center);
    if (v.lengthSq() < 1e-10) continue;
    n.fromBufferAttribute(normal, i);
    score += n.dot(v.normalize());
  }
  if (score >= 0) return;
  const index = geometry.getIndex();
  if (!index) return;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, a);
  }
  index.needsUpdate = true;
  geometry.computeVertexNormals();
}

function transformGeometry(geometry: BufferGeometry, matrix: Matrix4): void {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const point = new Vector3();
  const direction = new Vector3();
  const normalMatrix = new Matrix4().copy(matrix).invert().transpose();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(matrix);
    position.setXYZ(i, point.x, point.y, point.z);
    if (normal) {
      direction.fromBufferAttribute(normal, i).transformDirection(normalMatrix).normalize();
      normal.setXYZ(i, direction.x, direction.y, direction.z);
    }
  }
  position.needsUpdate = true;
  if (normal) normal.needsUpdate = true;
  geometry.computeBoundingSphere();
}

function addRoundedCap(
  stations: SweepStation[],
  atStart: boolean,
  length: number,
  steps = 3,
): SweepStation[] {
  const anchor = atStart ? stations[0] : stations[stations.length - 1];
  const neighbour = atStart ? stations[1] : stations[stations.length - 2];
  // Outward direction of this end, derived from the sweep instead of assuming +x
  // (the torso, for example, is swept from the chest towards the rump).
  const direction = new Vector3().subVectors(anchor.position, neighbour.position).normalize();
  const cap: SweepStation[] = [];
  for (let k = 1; k <= steps; k++) {
    const angle = (k / (steps + 1)) * (Math.PI / 2);
    const scale = Math.cos(angle);
    cap.push({
      position: anchor.position.clone().addScaledVector(direction, Math.sin(angle) * length),
      ry: anchor.ry * scale,
      rz: anchor.rz * scale,
      exponent: anchor.exponent,
    });
  }
  // Stations must run monotonically outward: tip → neck before the body,
  // body → neck → tip after it (otherwise the cap folds back into the sweep).
  return atStart ? [...cap.reverse(), ...stations] : [...stations, ...cap];
}

// ---------------------------------------------------------------------------
// Torso
// ---------------------------------------------------------------------------

/** [u, topline, belly line, half width] from chest (0) to rump (1). */
const TORSO_PROFILE: readonly [number, number, number, number][] = [
  [0.0, 1.42, 1.06, 0.14],
  [0.05, 1.52, 1.0, 0.18],
  [0.14, 1.6, 0.96, 0.215],
  [0.28, 1.58, 0.95, 0.24],
  [0.44, 1.52, 0.955, 0.25],
  [0.58, 1.51, 0.99, 0.245],
  [0.72, 1.55, 1.04, 0.235],
  [0.86, 1.57, 1.1, 0.2],
  [0.95, 1.53, 1.16, 0.15],
  [1.0, 1.45, 1.2, 0.09],
];

const TORSO_X_CHEST = 0.56;
const TORSO_X_RUMP = -0.6;

function buildTorso(material: CoatMaterials['body']): Mesh {
  const stations: SweepStation[] = [];
  const segments = 44;
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const x = TORSO_X_CHEST + (TORSO_X_RUMP - TORSO_X_CHEST) * u;
    const top = profileValue(
      TORSO_PROFILE.map((entry) => [entry[0], entry[1]] as [number, number]),
      u,
    );
    const bottom = profileValue(
      TORSO_PROFILE.map((entry) => [entry[0], entry[2]] as [number, number]),
      u,
    );
    const halfWidth = profileValue(
      TORSO_PROFILE.map((entry) => [entry[0], entry[3]] as [number, number]),
      u,
    );
    stations.push({
      position: new Vector3(x, (top + bottom) / 2, 0),
      ry: (top - bottom) / 2,
      rz: halfWidth,
      exponent: 2.25,
    });
  }
  const rounded = addRoundedCap(addRoundedCap(stations, false, 0.1), true, 0.1);
  const geometry = sweepGeometry(rounded, {
    radialSegments: 28,
    uvLength: 3,
    capStart: true,
    capEnd: true,
  });
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// ---------------------------------------------------------------------------
// Neck and head
// ---------------------------------------------------------------------------

const NECK_POINTS = [
  new Vector3(0.42, 1.26, 0),
  new Vector3(0.62, 1.44, 0),
  new Vector3(0.78, 1.6, 0),
  new Vector3(0.95, 1.76, 0),
];

const NECK_RADII: readonly [number, number, number][] = [
  // t, vertical radius, lateral radius
  [0.0, 0.25, 0.16],
  [0.3, 0.215, 0.145],
  [0.6, 0.18, 0.125],
  [0.85, 0.15, 0.108],
  [1.0, 0.13, 0.098],
];

function neckCurve(): CatmullRomCurve3 {
  return new CatmullRomCurve3(NECK_POINTS, false, 'catmullrom', 0.5);
}

function neckRadius(t: number): { ry: number; rz: number } {
  return {
    ry: profileValue(NECK_RADII.map((entry) => [entry[0], entry[1]] as [number, number]), t),
    rz: profileValue(NECK_RADII.map((entry) => [entry[0], entry[2]] as [number, number]), t),
  };
}

/** Frame at a curve parameter: position, tangent and crest ("up") direction. */
function neckFrame(curve: CatmullRomCurve3, t: number): {
  position: Vector3;
  tangent: Vector3;
  crest: Vector3;
} {
  const position = curve.getPoint(t);
  const tangent = curve.getTangent(t).normalize();
  const crest = new Vector3(-tangent.y, tangent.x, 0).normalize();
  return { position, tangent, crest };
}

function buildNeckSegment(
  curve: CatmullRomCurve3,
  t0: number,
  t1: number,
  radialSegments = 22,
): BufferGeometry {
  const stations: SweepStation[] = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = t0 + (t1 - t0) * (i / steps);
    const { position } = neckFrame(curve, t);
    const { ry, rz } = neckRadius(t);
    stations.push({ position, ry, rz, exponent: 2.15 });
  }
  return sweepGeometry(stations, {
    radialSegments,
    capStart: t0 === 0,
    capEnd: false,
    uvLength: 2,
  });
}

/** Rotation (rad) that drops the facial line relative to the neck tangent. */
const HEAD_DROP = 1.9;

const HEAD_PROFILE: readonly [number, number, number, number][] = [
  // x, vertical radius, lateral radius, centre offset (down = negative)
  [0.0, 0.1, 0.09, 0.0],
  [0.07, 0.122, 0.102, -0.004],
  [0.18, 0.134, 0.1, -0.018],
  [0.3, 0.118, 0.088, -0.026],
  [0.42, 0.092, 0.073, -0.022],
  [0.52, 0.075, 0.06, -0.012],
  [0.585, 0.05, 0.042, 0.0],
];

function buildHead(): BufferGeometry {
  const stations: SweepStation[] = HEAD_PROFILE.map(([x, ry, rz, offset]) => ({
    position: new Vector3(x, offset, 0),
    ry,
    rz,
    exponent: 2.2,
  }));
  const rounded = addRoundedCap(stations, false, 0.035, 2);
  return sweepGeometry(rounded, { radialSegments: 20, capStart: true, capEnd: true, uvLength: 1 });
}

function buildEar(material: CoatMaterials['points'], inner: CoatMaterials['earInner']): Group {
  const group = new Group();
  const stations: SweepStation[] = [];
  const steps = 6;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    stations.push({
      position: new Vector3(-0.035 * t * t, 0.135 * t, 0),
      ry: 0.036 * (1 - t * 0.82),
      rz: 0.026 * (1 - t * 0.82),
      exponent: 1.9,
    });
  }
  const outer = new Mesh(sweepGeometry(stations, { radialSegments: 12, uvLength: 1 }), material);
  outer.castShadow = true;

  const innerStations = stations.map((station) => ({
    ...station,
    position: station.position.clone().add(new Vector3(0.008, 0, 0.014)),
    ry: station.ry * 0.7,
    rz: station.rz * 0.45,
  }));
  const innerMesh = new Mesh(
    sweepGeometry(innerStations, { radialSegments: 10, uvLength: 1 }),
    inner,
  );

  group.add(outer, innerMesh);
  return group;
}

/** Flat alpha-tested hair ribbon along the neck crest. */
function buildManeRibbon(
  curve: CatmullRomCurve3,
  t0: number,
  t1: number,
  side: number,
  material: CoatMaterials['mane'],
  localMatrix: Matrix4,
): Mesh {
  const steps = 16;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    const t = t0 + (t1 - t0) * s;
    const { position, crest } = neckFrame(curve, t);
    const { ry, rz } = neckRadius(t);
    const wave = Math.sin(s * Math.PI * 3.5) * 0.015;

    // Three rows hugging the neck surface, in normalised (crest, lateral) units
    // of the cross-section: just above the crest, over the "shoulder" of the
    // superellipse and down onto the side of the neck. A straight chord from the
    // crest to the side would cut through the cross-section and be hidden.
    const rows: readonly (readonly [number, number])[] = [
      [1.06, 0],
      [0.84, 0.84],
      [0.1, 1.1],
    ];
    for (const [alongCrest, lateral] of rows) {
      positions.push(
        position.x + crest.x * alongCrest * ry,
        position.y + crest.y * alongCrest * ry,
        position.z + side * lateral * (rz + wave),
      );
    }
    uvs.push(s, 0, s, 0.5, s, 1);
  }

  for (let i = 0; i < steps; i++) {
    const a = i * 3;
    indices.push(a, a + 3, a + 1, a + 3, a + 4, a + 1);
    indices.push(a + 1, a + 4, a + 2, a + 4, a + 5, a + 2);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  transformGeometry(geometry, localMatrix);

  const mesh = new Mesh(geometry, material);
  mesh.name = 'mane';
  mesh.castShadow = true;
  return mesh;
}

function buildForelock(material: CoatMaterials['mane']): Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    const root = new Vector3(0.02 + s * 0.02, 0.11 - s * 0.02, (s - 0.5) * 0.09);
    // Lies forward over the forehead, just above the head surface.
    const tip = root.clone().add(new Vector3(0.12 + s * 0.05, 0.02, (s - 0.5) * 0.1));
    positions.push(root.x, root.y, root.z, tip.x, tip.y, tip.z);
    uvs.push(s, 0, s, 1);
  }
  for (let i = 0; i < steps; i++) {
    const a = i * 2;
    indices.push(a, a + 2, a + 1, a + 2, a + 3, a + 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = true;
  return mesh;
}

// ---------------------------------------------------------------------------
// Legs
// ---------------------------------------------------------------------------

function buildUpperLeg(spec: LegSpec): BufferGeometry {
  const stations: SweepStation[] = [];
  const steps = 10;
  const isFront = spec.index < 2;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = -spec.upperLen * t;
    let ry: number;
    let rz: number;
    if (isFront) {
      // Shoulder muscle bulging into a slim elbow.
      ry = 0.135 - 0.055 * t;
      rz = 0.115 - 0.04 * t;
    } else {
      // Thigh and gaskin.
      ry = 0.175 - 0.115 * Math.pow(t, 0.8);
      rz = 0.15 - 0.095 * Math.pow(t, 0.8);
    }
    stations.push({ position: new Vector3(0, y, 0), ry, rz, exponent: 2.0 });
  }
  return sweepGeometry(stations, {
    radialSegments: 18,
    capStart: true,
    capEnd: false,
    uvLength: 2,
  });
}

function buildLowerLeg(spec: LegSpec): BufferGeometry {
  const stations: SweepStation[] = [];
  const isFront = spec.index < 2;
  const length = spec.lowerLen;
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    let ry: number;
    let rz: number;
    if (isFront) {
      // Forearm -> knee -> cannon -> fetlock.
      if (t < 0.38) {
        const k = t / 0.38;
        ry = 0.095 - 0.042 * k;
        rz = 0.082 - 0.034 * k;
      } else if (t < 0.52) {
        const k = (t - 0.38) / 0.14;
        ry = 0.053 - 0.004 * Math.sin(k * Math.PI);
        rz = 0.048 - 0.004 * Math.sin(k * Math.PI);
      } else {
        const k = (t - 0.52) / 0.48;
        ry = 0.037 + 0.004 * Math.sin(k * Math.PI) + (k > 0.9 ? 0.004 : 0);
        rz = 0.034 + 0.004 * Math.sin(k * Math.PI) + (k > 0.9 ? 0.004 : 0);
      }
    } else {
      // Cannon, slightly slimmer than the front.
      ry = 0.052 - 0.018 * t;
      rz = 0.046 - 0.014 * t;
    }
    stations.push({ position: new Vector3(0, -length * t, 0), ry, rz, exponent: 1.95 });
  }
  return sweepGeometry(stations, {
    radialSegments: 16,
    capStart: true,
    capEnd: false,
    uvLength: 2,
  });
}

function buildFoot(
  spec: LegSpec,
  coat: CoatMaterials['body'],
  hoofMaterial: CoatMaterials['hoof'],
): { pastern: Mesh; hoof: Mesh } {
  const pasternStations: SweepStation[] = [];
  const pasternLength = spec.footLen - 0.1;
  for (let i = 0; i <= 4; i++) {
    const t = i / 4;
    pasternStations.push({
      position: new Vector3(0.004 * t, -pasternLength * t, 0),
      ry: 0.038 + 0.006 * t,
      rz: 0.036 + 0.006 * t,
      exponent: 1.9,
    });
  }
  const pastern = new Mesh(
    sweepGeometry(pasternStations, { radialSegments: 14, capStart: false, capEnd: false }),
    coat,
  );
  pastern.castShadow = true;

  const hoofStations: SweepStation[] = [];
  const hoofLength = 0.1;
  for (let i = 0; i <= 4; i++) {
    const t = i / 4;
    hoofStations.push({
      position: new Vector3(0.012 * t, -hoofLength * t, 0),
      ry: 0.045 + 0.014 * Math.pow(t, 0.6),
      rz: 0.042 + 0.012 * Math.pow(t, 0.6),
      exponent: 2.1,
    });
  }
  const hoof = new Mesh(
    sweepGeometry(hoofStations, { radialSegments: 16, capStart: true, capEnd: true }),
    hoofMaterial,
  );
  hoof.name = 'hoof';
  hoof.position.y = -pasternLength;
  hoof.castShadow = true;
  hoof.receiveShadow = true;
  return { pastern, hoof };
}

function buildLeg(spec: LegSpec, coat: CoatMaterials): LegRig {
  const upper = new Group();
  upper.position.set(spec.hip.x, spec.hip.y, spec.z);
  const upperMesh = new Mesh(buildUpperLeg(spec), coat.body);
  upperMesh.castShadow = true;
  upperMesh.receiveShadow = true;
  upper.add(upperMesh);

  const lower = new Group();
  lower.position.y = -spec.upperLen;
  const lowerMesh = new Mesh(buildLowerLeg(spec), coat.body);
  lowerMesh.castShadow = true;
  lowerMesh.receiveShadow = true;
  lower.add(lowerMesh);

  const foot = new Group();
  foot.position.y = -spec.lowerLen;
  const { pastern, hoof } = buildFoot(spec, coat.points, coat.hoof);
  foot.add(pastern, hoof);

  const kneeBall = new Mesh(new SphereGeometry(spec.index < 2 ? 0.05 : 0.062, 12, 10), coat.body);
  kneeBall.castShadow = true;
  const fetlockBall = new Mesh(new SphereGeometry(0.042, 12, 10), coat.points);
  fetlockBall.castShadow = true;
  lower.add(kneeBall);
  foot.add(fetlockBall);

  lower.add(foot);
  upper.add(lower);
  return { spec, upper, lower, foot, upperMesh, lowerMesh };
}

// ---------------------------------------------------------------------------
// Tail
// ---------------------------------------------------------------------------

function buildTail(coat: CoatMaterials): Group[] {
  const segments: Group[] = [];
  let parent: Group | null = null;
  const lengths = [0.16, 0.16, 0.18];
  for (let i = 0; i < lengths.length; i++) {
    const group = new Group();
    if (parent) {
      group.position.y = -lengths[i - 1];
      parent.add(group);
    }
    const stations: SweepStation[] = [];
    const steps = 6;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const radius = 0.055 * (1 - (i * lengths.length + k) / (lengths.length * steps + 1));
      stations.push({
        position: new Vector3(-0.02 * t * (i + 1), -lengths[i] * t, 0),
        ry: radius,
        rz: radius * 0.9,
        exponent: 2.0,
      });
    }
    const mesh = new Mesh(
      sweepGeometry(stations, { radialSegments: 12, capStart: i === 0, capEnd: i === 2 }),
      coat.body,
    );
    mesh.castShadow = true;
    group.add(mesh);
    segments.push(group);
    parent = group;
  }

  // Long hair bundle hanging from the last segment.
  const hairStations: SweepStation[] = [];
  const hairLength = 0.56;
  const hairSteps = 12;
  for (let k = 0; k <= hairSteps; k++) {
    const t = k / hairSteps;
    hairStations.push({
      position: new Vector3(-0.05 * t * t, -hairLength * t, 0.01 * Math.sin(t * Math.PI)),
      ry: 0.055 * (1 - t * 0.72),
      rz: 0.05 * (1 - t * 0.72),
      exponent: 2.0,
    });
  }
  const hair = new Mesh(
    sweepGeometry(hairStations, { radialSegments: 10, capStart: false, capEnd: true }),
    coat.tail,
  );
  hair.castShadow = true;
  segments[segments.length - 1].add(hair);

  return segments;
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

export function buildHorseRig(coat: CoatMaterials): HorseRig {
  const root = new Group();
  const body = new Group();
  root.add(body);

  const geometries: BufferGeometry[] = [];
  const pickables: Mesh[] = [];
  const bodyPivot = new Vector3(0, 1.1, 0);

  const torso = buildTorso(coat.body);
  body.add(torso);
  pickables.push(torso);
  geometries.push(torso.geometry);

  // Neck: two segments so the crest can arch.
  const curve = neckCurve();
  const neckBase = new Group();
  const neckMid = new Group();
  const baseFrame = neckFrame(curve, 0);
  const midFrame = neckFrame(curve, 0.5);
  const endFrame = neckFrame(curve, 1);

  neckBase.position.copy(baseFrame.position);
  const baseQuaternion = new Quaternion().setFromUnitVectors(DOWN, baseFrame.tangent);
  neckBase.quaternion.copy(baseQuaternion);
  body.add(neckBase);

  const midQuaternion = new Quaternion().setFromUnitVectors(DOWN, midFrame.tangent);
  neckMid.position.copy(midFrame.position).sub(baseFrame.position).applyQuaternion(baseQuaternion.clone().invert());
  // Keep `midQuaternion` intact: the head transform below derives from it.
  neckMid.quaternion.copy(midQuaternion.clone().premultiply(baseQuaternion.clone().invert()));
  neckBase.add(neckMid);

  const baseInverse = new Matrix4()
    .compose(baseFrame.position, baseQuaternion, new Vector3(1, 1, 1))
    .invert();
  const midInverse = new Matrix4()
    .compose(midFrame.position, midQuaternion, new Vector3(1, 1, 1))
    .invert();

  const neckGeometryA = buildNeckSegment(curve, 0, 0.5);
  transformGeometry(neckGeometryA, baseInverse);
  const neckMeshA = new Mesh(neckGeometryA, coat.body);
  neckMeshA.castShadow = true;
  neckMeshA.receiveShadow = true;
  neckBase.add(neckMeshA);
  pickables.push(neckMeshA);
  geometries.push(neckGeometryA);

  const neckGeometryB = buildNeckSegment(curve, 0.5, 1);
  transformGeometry(neckGeometryB, midInverse);
  const neckMeshB = new Mesh(neckGeometryB, coat.body);
  neckMeshB.castShadow = true;
  neckMeshB.receiveShadow = true;
  neckMid.add(neckMeshB);
  pickables.push(neckMeshB);
  geometries.push(neckGeometryB);

  const maneRightA = buildManeRibbon(curve, 0, 0.5, 1, coat.mane, baseInverse);
  const maneLeftA = buildManeRibbon(curve, 0, 0.5, -1, coat.mane, baseInverse);
  const maneRightB = buildManeRibbon(curve, 0.5, 1, 1, coat.mane, midInverse);
  const maneLeftB = buildManeRibbon(curve, 0.5, 1, -1, coat.mane, midInverse);
  neckBase.add(maneRightA, maneLeftA);
  neckMid.add(maneRightB, maneLeftB);
  for (const ribbon of [maneRightA, maneLeftA, maneRightB, maneLeftB]) {
    geometries.push(ribbon.geometry);
    pickables.push(ribbon);
  }

  // Head.
  const head = new Group();
  head.position.copy(endFrame.position).sub(midFrame.position).applyQuaternion(midQuaternion.clone().invert());
  head.quaternion.copy(new Quaternion().setFromUnitVectors(DOWN, endFrame.tangent).premultiply(midQuaternion.clone().invert()));
  neckMid.add(head);

  const headPivot = new Group();
  // The head mesh is modelled along +x (nose) with +y as the forehead, while
  // the group convention uses -y as "along the neck". Roll the mesh by -90°
  // and drop the facial line so the relaxed head hangs at ~55° below horizontal.
  headPivot.rotation.z = -Math.PI / 2 - HEAD_DROP;
  head.add(headPivot);

  const headGeometry = buildHead();
  const headMesh = new Mesh(headGeometry, coat.body);
  headMesh.name = 'head';
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headPivot.add(headMesh);
  pickables.push(headMesh);
  geometries.push(headGeometry);

  const muzzleMesh = new Mesh(new SphereGeometry(0.05, 14, 10), coat.muzzle);
  muzzleMesh.name = 'muzzle';
  muzzleMesh.position.set(0.585, -0.008, 0);
  muzzleMesh.scale.set(0.75, 0.75, 0.9);
  muzzleMesh.castShadow = true;
  headPivot.add(muzzleMesh);
  pickables.push(muzzleMesh);
  geometries.push(muzzleMesh.geometry);

  for (const side of [1, -1]) {
    const eye = new Mesh(new SphereGeometry(0.028, 16, 12), coat.eye);
    eye.position.set(0.105, 0.028, side * 0.088);
    eye.scale.set(1, 1, 0.8);
    eye.castShadow = true;
    headPivot.add(eye);
    pickables.push(eye);
    geometries.push(eye.geometry);

    const nostril = new Mesh(new SphereGeometry(0.016, 10, 8), coat.muzzle);
    nostril.position.set(0.556, -0.012, side * 0.047);
    nostril.scale.set(0.8, 1.1, 0.7);
    headPivot.add(nostril);
    geometries.push(nostril.geometry);
  }

  const earRight = buildEar(coat.points, coat.earInner);
  earRight.position.set(0.03, 0.1, 0.052);
  earRight.rotation.set(0.28, 0, 0.1); // tips lean slightly back towards the poll
  const earLeft = buildEar(coat.points, coat.earInner);
  earLeft.position.set(0.03, 0.1, -0.052);
  earLeft.rotation.set(-0.28, 0, 0.1);
  headPivot.add(earRight, earLeft);

  const forelock = buildForelock(coat.mane);
  headPivot.add(forelock);
  pickables.push(forelock);
  geometries.push(forelock.geometry);

  // Tail.
  const tail = buildTail(coat);
  const tailRoot = tail[0];
  tailRoot.position.set(-0.585, 1.47, 0);
  tailRoot.rotation.z = -0.45; // dock leaves the croup backwards/down ...
  // ... and curls back towards the vertical so the hair hangs down, not backwards.
  tail[1].rotation.z = 0.2;
  tail[2].rotation.z = 0.2;
  body.add(tailRoot);
  for (const segment of tail) {
    segment.traverse((child) => {
      if (child instanceof Mesh) {
        pickables.push(child);
        geometries.push(child.geometry);
      }
    });
  }

  // Legs.
  const legs = LEGS.map((spec) => {
    const rig = buildLeg(spec, coat);
    body.add(rig.upper);
    rig.upper.traverse((child) => {
      if (child instanceof Mesh) {
        pickables.push(child);
        geometries.push(child.geometry);
      }
    });
    return rig;
  });

  return {
    root,
    body,
    torso,
    neckBase,
    neckMid,
    head,
    earRight,
    earLeft,
    tail,
    legs,
    pickables,
    bodyPivot,
    dispose() {
      for (const geometry of geometries) geometry.dispose();
      coat.dispose();
    },
  };
}
