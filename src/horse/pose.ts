/**
 * Procedural gait poser.
 *
 * Hoof targets are defined in the horse's root frame: during the stance phase a
 * hoof travels backwards at exactly the body speed, so it stays planted in the
 * world. The body's bob, pitch and "reach drop" are then compensated when the
 * targets are transformed into body space, which keeps the hooves glued to the
 * ground instead of floating or sliding.
 */

import {
  BODY_PIVOT_Y,
  FETLOCK_HEIGHT,
  type LegSpec,
  legReach,
} from './anatomy';
import { type GaitDef, isStance, legCyclePhase } from './gaits';
import { forwardTwoBone, rotate2d, solveTwoBone, type Vec2 } from './ik';

export interface BodyTransform {
  /** Vertical offset of the body (bob minus reach drop). */
  y: number;
  /** Pitch about the z axis, radians. Positive = nose up. */
  pitch: number;
}

export interface LegSolution {
  readonly index: number;
  readonly stance: boolean;
  /** Hip joint position in body-local space (includes scapula swing). */
  readonly hip: Vec2;
  /** Fetlock target in body-local space, already compensated for the body. */
  readonly target: Vec2;
  readonly upper: number;
  readonly lower: number;
  /** Local rotation of the foot, keeps the hoof flat on the ground. */
  readonly foot: number;
  /** Fetlock height above the ground in root space. */
  readonly fetlockY: number;
  /** Lowest point of the hoof in root space (0 = touching the ground). */
  readonly hoofY: number;
  /** 0..1, how far the hoof is lifted relative to the gait's lift. */
  readonly lift: number;
}

/** Longest toe/heel overhang of the hoof relative to the fetlock axis. */
export const HOOF_TOE = 0.065;
export const HOOF_HEEL = 0.05;
/** Safety cap for the body drop so the legs never fold onto the belly. */
export const MAX_BODY_DROP = 0.2;

function smoothstep(t: number): number {
  const x = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return x * x * (3 - 2 * x);
}

/** Body-local point -> root frame, including pitch about the body pivot and bob. */
export function bodyToWorld(point: Vec2, body: BodyTransform): Vec2 {
  const rotated = rotate2d(
    { x: point.x - BODY_PIVOT.x, y: point.y - BODY_PIVOT.y },
    body.pitch,
  );
  return { x: rotated.x + BODY_PIVOT.x, y: rotated.y + BODY_PIVOT.y + body.y };
}

/** Root frame -> body-local point (inverse of `bodyToWorld`). */
export function worldToBody(point: Vec2, body: BodyTransform): Vec2 {
  const rotated = rotate2d(
    { x: point.x - BODY_PIVOT.x, y: point.y - BODY_PIVOT.y - body.y },
    -body.pitch,
  );
  return { x: rotated.x + BODY_PIVOT.x, y: rotated.y + BODY_PIVOT.y };
}

const BODY_PIVOT: Vec2 = { x: 0, y: BODY_PIVOT_Y };

/** Horizontal travel of a hoof relative to its rest position, in root space. */
export function hoofTravel(gait: GaitDef, phase: number, stride: number): number {
  if (gait.duty >= 1 || stride <= 0) return 0;
  const half = (stride * gait.duty) / 2;
  if (isStance(gait, phase)) {
    // Touchdown at +half, liftoff at -half, at exactly the body speed.
    return half * (1 - (2 * phase) / gait.duty);
  }
  const swing = (phase - gait.duty) / (1 - gait.duty);
  return half * (2 * smoothstep(swing) - 1);
}

/** Normalised hoof lift (0..1) over the swing phase. */
export function hoofLift(gait: GaitDef, phase: number): number {
  if (gait.duty >= 1 || isStance(gait, phase)) return 0;
  const swing = (phase - gait.duty) / (1 - gait.duty);
  return Math.pow(Math.sin(Math.PI * swing), 0.85);
}

/** Scapula / hip joint oscillation along x (the "fake scapula" reach helper). */
export function hipSwing(spec: LegSpec, gait: GaitDef, phase: number): number {
  if (gait.duty >= 1) return 0;
  if (isStance(gait, phase)) {
    return spec.scapulaSwing * Math.cos((Math.PI * phase) / gait.duty);
  }
  const swing = (phase - gait.duty) / (1 - gait.duty);
  return -spec.scapulaSwing * Math.cos(Math.PI * swing);
}

/** Rest-frame hoof target (root space) for a leg. */
export function hoofRestTarget(
  spec: LegSpec,
  gait: GaitDef,
  phase: number,
  stride: number,
): Vec2 {
  return {
    x: spec.hip.x + spec.footRestX + hoofTravel(gait, phase, stride),
    y: FETLOCK_HEIGHT + gait.lift * hoofLift(gait, phase),
  };
}

/**
 * How far the body has to sink so that every hoof target — planted or just
 * lifting off — stays within the legs' reach. Evaluated in the pitched body
 * frame so the result is exact.
 */
export function bodyDrop(
  specs: readonly LegSpec[],
  gait: GaitDef,
  phases: readonly number[],
  stride: number,
  pitch: number,
  baseY: number,
): number {
  if (gait.duty >= 1) return 0;
  let drop = 0;
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const phase = phases[i];
    const target = hoofRestTarget(spec, gait, phase, stride);
    const hip = {
      x: spec.hip.x + hipSwing(spec, gait, phase),
      y: spec.hip.y,
    };
    const hipWorld = rotate2d(
      { x: hip.x - BODY_PIVOT.x, y: hip.y - BODY_PIVOT.y },
      pitch,
    );
    hipWorld.x += BODY_PIVOT.x;
    hipWorld.y += BODY_PIVOT.y;
    const dx = Math.abs(target.x - hipWorld.x);
    const reach = legReach(spec);
    const needed = Math.sqrt(Math.max(0, reach * reach - dx * dx));
    // The body may only sink by the difference between the reachable height and
    // the current hip-to-hoof span (bob included).
    drop = Math.max(drop, hipWorld.y + baseY - target.y - needed);
  }
  return Math.min(Math.max(0, drop), MAX_BODY_DROP);
}

/** Body bob and pitch for a given cycle phase. */
export function bodyMotion(gait: GaitDef, cyclePhase: number, speed: number): BodyTransform {
  const bobPhase = 2 * Math.PI * gait.bobCycles * (cyclePhase - gait.duty / 2);
  const bob = -gait.bob * Math.cos(bobPhase);
  const pitch = gait.pitch * Math.sin(bobPhase) - 0.012 * Math.min(1, speed / 13);
  return { y: bob, pitch };
}

/** Full pose for one stride cycle. */
export function solvePose(
  specs: readonly LegSpec[],
  gait: GaitDef,
  cyclePhase: number,
  speed: number,
  stride: number,
): { body: BodyTransform; legs: LegSolution[] } {
  // Same convention as `legPhase`: a leg's phase counts from its own touchdown.
  const phases = gait.offsets.map((_, leg) => legCyclePhase(gait, leg, cyclePhase));
  const motion = bodyMotion(gait, cyclePhase, speed);
  const drop = bodyDrop(specs, gait, phases, stride, motion.pitch, motion.y);
  const body: BodyTransform = { y: motion.y - drop, pitch: motion.pitch };

  const legs = specs.map((spec, index) => {
    const phase = phases[index];
    const rest = hoofRestTarget(spec, gait, phase, stride);
    const lift = hoofLift(gait, phase);
    // Inverse body transform so the hoof lands on its planted root-frame target.
    let target = worldToBody(rest, body);
    const hip = { x: spec.hip.x + hipSwing(spec, gait, phase), y: spec.hip.y };
    // A leg cannot fold tighter than the difference of its bones: a swing hoof
    // that would come closer to the joint (high lift over a sunken body) is
    // pulled out to that limit, i.e. it is lifted a little less.
    const minSpan = Math.abs(spec.upperLen - spec.lowerLen) + 1e-6;
    const spanX = target.x - hip.x;
    const spanY = target.y - hip.y;
    const span = Math.hypot(spanX, spanY);
    let fetlockY = rest.y;
    if (span < minSpan) {
      const scale = minSpan / Math.max(span, 1e-9);
      target = span > 1e-9 ? { x: hip.x + spanX * scale, y: hip.y + spanY * scale } : { x: hip.x, y: hip.y - minSpan };
      fetlockY = bodyToWorld(target, body).y;
    }
    const solution = solveTwoBone(hip, target, spec.upperLen, spec.lowerLen, spec.bend);
    // Keep the hoof flat on the ground; during the swing the toe droops.
    const foot = -(body.pitch + solution.upper + solution.lower) - 1.05 * lift;
    const total = body.pitch + solution.upper + solution.lower + foot;
    const hoofY =
      fetlockY -
      spec.footLen * Math.cos(total) -
      Math.max(HOOF_TOE, HOOF_HEEL) * Math.abs(Math.sin(total));
    return {
      index,
      stance: isStance(gait, phase),
      hip,
      target,
      upper: solution.upper,
      lower: solution.lower,
      foot,
      fetlockY,
      hoofY,
      lift,
    };
  });

  return { body, legs };
}

/** Forward kinematics of a solved leg, for tests and debugging. */
export function legForward(
  spec: LegSpec,
  solution: LegSolution,
): { joint: Vec2; end: Vec2 } {
  return forwardTwoBone(solution.hip, spec.upperLen, spec.lowerLen, {
    upper: solution.upper,
    lower: solution.lower,
  });
}
