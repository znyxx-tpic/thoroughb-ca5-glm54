/**
 * Anatomy of the horse, in metres.
 *
 * Reference: withers height (Widerristhöhe) 1.62 m. All proportions follow
 * equine morphometry (body length ~0.96 WH, head length ~0.38 WH,
 * elbow-to-ground ~0.58 WH, cannon bone ~0.26 WH, hoof height ~0.06 WH).
 *
 * Coordinate system: +x points forward (nose), +y up, +z to the horse's right
 * (forward × up = +z). Legs/ears named "right" therefore sit on the +z side.
 * The body-space origin sits on the ground between the four hooves.
 */

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export type LegIndex = 0 | 1 | 2 | 3;

export const WITHERS_HEIGHT = 1.62;

/** Ground clearance of the fetlock joint when the hoof is flat on the ground. */
export const FETLOCK_HEIGHT = 0.24;

/** Height of the body pivot (used for pitch/roll) above the ground. */
export const BODY_PIVOT_Y = 1.1;

export interface LegSpec {
  readonly index: LegIndex;
  readonly label: string;
  /** Shoulder (front) or hip (hind) joint position in body space. */
  readonly hip: Vec2;
  /** Lateral offset of the leg from the body centre line. */
  readonly z: number;
  /** Length of the upper bone: shoulder→elbow (front) / hip→hock (hind). */
  readonly upperLen: number;
  /** Length of the lower bone: elbow→fetlock (front) / hock→fetlock (hind). */
  readonly lowerLen: number;
  /** Rigid foot: fetlock→ground (pastern + hoof). */
  readonly footLen: number;
  /** +1: the joint bulges towards +x (forward), -1: towards -x (backward). */
  readonly bend: 1 | -1;
  /** Rest x offset of the fetlock relative to the hip joint. */
  readonly footRestX: number;
  /** Amplitude of the scapula/hip joint oscillation along x (the "fake scapula"). */
  readonly scapulaSwing: number;
}

const FRONT = {
  hip: { x: 0.4, y: 1.14 },
  upperLen: 0.26,
  lowerLen: 0.69,
  footLen: FETLOCK_HEIGHT,
  bend: -1 as const,
  footRestX: 0,
  scapulaSwing: 0.13,
};

const HIND = {
  hip: { x: -0.34, y: 1.1 },
  upperLen: 0.7,
  lowerLen: 0.33,
  footLen: FETLOCK_HEIGHT,
  bend: -1 as const,
  footRestX: -0.15,
  scapulaSwing: 0.12,
};

/** Leg order: 0 = right fore, 1 = left fore, 2 = right hind, 3 = left hind. */
export const LEGS: readonly LegSpec[] = [
  { ...FRONT, index: 0, label: 'right fore', z: 0.17 },
  { ...FRONT, index: 1, label: 'left fore', z: -0.17 },
  { ...HIND, index: 2, label: 'right hind', z: 0.175 },
  { ...HIND, index: 3, label: 'left hind', z: -0.175 },
];

/** Total reach of a leg (upper + lower bone). */
export function legReach(spec: LegSpec): number {
  return spec.upperLen + spec.lowerLen;
}

/** Rest distance from the hip joint down to the fetlock. */
export function restLegSpan(spec: LegSpec): number {
  return Math.hypot(spec.footRestX, spec.hip.y - FETLOCK_HEIGHT);
}
