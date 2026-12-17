/**
 * Horse controller: gait state machine, riding physics, secondary animation
 * (neck, head, ears, tail, breathing) and pose application to the rig.
 */

import { Euler, Quaternion, Vector3, type Group } from 'three';
import { LEGS } from './anatomy';
import {
  GAITS,
  frequencyForSpeed,
  gaitForSpeed,
  strideForSpeed,
  type GaitDef,
  type GaitName,
} from './gaits';
import { COAT_PRESETS, createCoatMaterials, type CoatMaterials, type CoatPreset } from './materials';
import { solvePose, type BodyTransform, type LegSolution } from './pose';
import { buildHorseRig, type HorseRig } from './skeleton';

const X_AXIS = new Vector3(1, 0, 0);
const Z_AXIS = new Vector3(0, 0, 1);
const BLEND_DURATION = 0.28;
const PADDOCK_RADIUS = 18.5;
/** Maximum heading change per second (rad) for ridden turns and fence deflection. */
export const MAX_TURN_RATE = 1.5;
const ACCELERATION = 2.2;

export interface HorseInput {
  /** Desired speed in m/s. */
  targetSpeed: number;
  /** -1 (left) .. 1 (right). */
  turn: number;
  /** Lower the head to the ground. */
  graze: boolean;
}

export interface HorseSnapshot {
  speed: number;
  gait: GaitName;
  gaitLabel: string;
  position: Vector3;
  heading: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Wraps an angle difference into (-π, π]. */
function wrapAngle(angle: number): number {
  return angle - Math.PI * 2 * Math.floor((angle + Math.PI) / (Math.PI * 2));
}

function blendLeg(a: LegSolution, b: LegSolution, t: number): LegSolution {
  return {
    ...b,
    hip: { x: lerp(a.hip.x, b.hip.x, t), y: b.hip.y },
    upper: lerp(a.upper, b.upper, t),
    lower: lerp(a.lower, b.lower, t),
    foot: lerp(a.foot, b.foot, t),
  };
}

export class Horse {
  readonly rig: HorseRig;
  private readonly coat: CoatMaterials;

  private speed = 0;
  private targetSpeed = 0;
  private heading = 0;
  private cyclePhase = 0;
  private gait: GaitDef = GAITS.idle;
  private previousGait: GaitDef = GAITS.idle;
  private previousPhase = 0;
  private previousStride = 0;
  private blend = 1;

  private clock = 0;
  private tailClock = 0;
  private grazeAmount = 0;
  private reaction = 0;
  private earFlick = 0;
  private earFlickTimer = 2.5;

  private readonly neckBaseRest: Quaternion;
  private readonly neckMidRest: Quaternion;
  private readonly headRest: Quaternion;
  private readonly earRightRest: Quaternion;
  private readonly earLeftRest: Quaternion;
  private readonly tailRest: Quaternion[];
  private readonly scratch = new Quaternion();
  private readonly scratchAlt = new Quaternion();
  private readonly scratchEuler = new Euler();
  private readonly bodyQuaternion = new Quaternion();
  private readonly bodyEuler = new Euler();
  private readonly scratchVector = new Vector3();
  private readonly pivot: Vector3;

  constructor(preset: CoatPreset = COAT_PRESETS[0]) {
    this.coat = createCoatMaterials(preset);
    this.rig = buildHorseRig(this.coat);
    this.neckBaseRest = this.rig.neckBase.quaternion.clone();
    this.neckMidRest = this.rig.neckMid.quaternion.clone();
    this.headRest = this.rig.head.quaternion.clone();
    this.earRightRest = this.rig.earRight.quaternion.clone();
    this.earLeftRest = this.rig.earLeft.quaternion.clone();
    this.tailRest = this.rig.tail.map((segment) => segment.quaternion.clone());
    this.pivot = this.rig.bodyPivot.clone();
  }

  get position(): Vector3 {
    return this.rig.root.position;
  }

  get currentSpeed(): number {
    return this.speed;
  }

  get currentGait(): GaitName {
    return this.gait.name;
  }

  /** Playful reaction to being clicked: head toss, ear flick and a neigh. */
  react(): void {
    this.reaction = 1;
    this.earFlick = 1;
  }

  setCoat(preset: CoatPreset): void {
    this.coat.apply(preset);
  }

  update(dt: number, input: HorseInput): HorseSnapshot {
    this.clock += dt;
    this.tailClock += dt;
    this.targetSpeed = Math.max(0, input.targetSpeed);

    // --- speed & gait -----------------------------------------------------
    const rate = 1 - Math.exp(-dt * ACCELERATION);
    this.speed += (this.targetSpeed - this.speed) * rate;
    if (this.speed < 0.02 && this.targetSpeed < 0.02) this.speed = 0;

    const nextGait = gaitForSpeed(this.speed);
    if (nextGait !== this.gait.name) {
      this.previousGait = this.gait;
      this.previousPhase = this.cyclePhase;
      this.previousStride = strideForSpeed(this.gait, this.speed);
      this.blend = 0;
      this.gait = GAITS[nextGait];
    }
    this.blend = Math.min(1, this.blend + dt / BLEND_DURATION);

    const stride = strideForSpeed(this.gait, this.speed);
    const frequency = frequencyForSpeed(this.gait, this.speed);
    this.cyclePhase = (this.cyclePhase + frequency * dt) % 1;

    // --- heading & position ----------------------------------------------
    // A standing horse does not pirouette on its planted hooves: the turn rate
    // scales with speed (a slow walking horse still turns).
    const speedFactor = clamp(this.speed / 6, 0, 1);
    const riddenStep =
      input.turn * MAX_TURN_RATE * (0.55 + 0.45 * speedFactor) * clamp(this.speed / 0.6, 0, 1) * dt;
    this.heading -= riddenStep;
    this.rig.root.rotation.y = this.heading;
    const forward = this.scratchVector.set(Math.cos(this.heading), 0, -Math.sin(this.heading));
    this.rig.root.position.addScaledVector(forward, this.speed * dt);
    const distance = Math.hypot(this.rig.root.position.x, this.rig.root.position.z);
    if (distance > PADDOCK_RADIUS) {
      const scale = PADDOCK_RADIUS / distance;
      this.rig.root.position.x *= scale;
      this.rig.root.position.z *= scale;
      // Run along the fence instead of pushing into it: bend the heading towards
      // the circle tangent that best matches the current direction of travel,
      // no faster than a ridden turn, and slow down while bending so the
      // planted hooves do not sweep sideways.
      const tangentX = -this.rig.root.position.z / PADDOCK_RADIUS;
      const tangentZ = this.rig.root.position.x / PADDOCK_RADIUS;
      const sign = tangentX * forward.x + tangentZ * forward.z >= 0 ? 1 : -1;
      const tangentHeading = Math.atan2(-sign * tangentZ, sign * tangentX);
      const remaining = wrapAngle(tangentHeading - this.heading);
      // The rein and the deflection share one turn-rate budget, so a rider
      // pushing into the fence cannot double the angular speed.
      const maxBend = Math.max(0, MAX_TURN_RATE * dt - Math.abs(riddenStep));
      const bend = clamp(remaining, -maxBend, maxBend);
      this.heading += bend;
      // Pushing into the fence (a large remaining angle) also slows the horse,
      // so the planted hooves sweep less while the heading swings round.
      const severity = Math.min(1, Math.abs(remaining) / (Math.PI / 2));
      const fenceSpeed = this.targetSpeed * (1 - 0.8 * severity);
      // Approached faster than the regular acceleration (a horse brakes harder
      // than it accelerates) but still smoothly, so the stride length and with
      // it the planted hooves do not snap.
      const braking = 1 - Math.exp(-dt * ACCELERATION * 2);
      if (this.speed > fenceSpeed) this.speed += (fenceSpeed - this.speed) * braking;
      this.rig.root.rotation.y = this.heading;
    }

    // --- pose -------------------------------------------------------------
    const pose = solvePose(LEGS, this.gait, this.cyclePhase, this.speed, stride);
    let body = pose.body;
    let legs = pose.legs;
    if (this.blend < 1) {
      const previous = solvePose(
        LEGS,
        this.previousGait,
        this.previousPhase,
        this.speed,
        this.previousStride,
      );
      const t = this.blend * this.blend * (3 - 2 * this.blend);
      body = {
        y: lerp(previous.body.y, pose.body.y, t),
        pitch: lerp(previous.body.pitch, pose.body.pitch, t),
      };
      legs = legs.map((leg, index) => blendLeg(previous.legs[index], leg, t));
    }

    this.applyBody(body);
    this.applyLegs(legs);
    this.applySecondary(dt, input);

    return {
      speed: this.speed,
      gait: this.gait.name,
      gaitLabel: this.gait.label,
      position: this.rig.root.position,
      heading: this.heading,
    };
  }

  private applyBody(body: BodyTransform): void {
    // A positive roll about x lowers the +z side. The trunk hangs between its
    // supporting legs, so it dips towards the side whose hind leg is swinging.
    const roll = -this.gait.roll * Math.sin(this.cyclePhase * Math.PI * 2);
    const quaternion = this.bodyQuaternion.setFromEuler(
      this.bodyEuler.set(roll, 0, body.pitch, 'XYZ'),
    );
    this.rig.body.quaternion.copy(quaternion);
    this.rig.body.position
      .copy(this.pivot)
      .sub(this.scratchVector.copy(this.pivot).applyQuaternion(quaternion));
    this.rig.body.position.y += body.y;
    // Breathing: the ribs widen laterally.
    const breath = 1 + 0.004 * Math.sin(this.clock * 1.35);
    this.rig.torso.scale.set(1, 1, breath);
  }

  private applyLegs(legs: readonly LegSolution[]): void {
    for (let i = 0; i < legs.length; i++) {
      const rig = this.rig.legs[i];
      const solution = legs[i];
      rig.upper.position.x = solution.hip.x;
      rig.upper.rotation.z = solution.upper;
      rig.lower.rotation.z = solution.lower;
      rig.foot.rotation.z = solution.foot;
    }
  }

  private applySecondary(dt: number, input: HorseInput): void {
    const moving = clamp(this.speed / 2.5, 0, 1);
    const gait = this.gait;

    // --- grazing blend ----------------------------------------------------
    const grazing = input.graze && this.speed < 0.15;
    this.grazeAmount += ((grazing ? 1 : 0) - this.grazeAmount) * (1 - Math.exp(-dt * 3));
    const graze = this.grazeAmount * this.grazeAmount * (3 - 2 * this.grazeAmount);

    // --- reaction ---------------------------------------------------------
    if (this.reaction > 0) this.reaction = Math.max(0, this.reaction - dt / 1.1);
    const reactionArc = Math.sin(Math.min(1, 1 - this.reaction) * Math.PI);

    // --- neck & head ------------------------------------------------------
    const bob = Math.sin(this.cyclePhase * Math.PI * 2 * gait.bobCycles + 0.7) * gait.headBob * moving;
    const idleSway = Math.sin(this.clock * 0.6) * 0.012 + Math.sin(this.clock * 0.23) * 0.01;
    const stretch = -gait.neckArch * moving; // > 0 when the neck is stretched out
    const neckAngle =
      gait.neckArch * moving +
      idleSway * (1 - moving) +
      bob * 0.45 -
      graze * 1.75 +
      reactionArc * 0.12;
    const midAngle =
      Math.sin(this.clock * 0.5 + 1.3) * 0.015 * (1 - moving) -
      graze * 0.1 +
      bob * 0.35;
    // Grazing: the face is held vertical, perpendicular to the lowered neck.
    // Galloping: the nose extends forward as the neck stretches.
    const headAngle =
      bob * 0.8 +
      Math.sin(this.clock * 0.8 + 0.4) * 0.02 * (1 - moving) +
      graze * 1.61 +
      stretch * 4 -
      reactionArc * 0.3;

    this.rig.neckBase.quaternion
      .copy(this.scratch.setFromAxisAngle(Z_AXIS, neckAngle))
      .multiply(this.neckBaseRest);
    this.rig.neckMid.quaternion
      .copy(this.scratch.setFromAxisAngle(Z_AXIS, midAngle))
      .multiply(this.neckMidRest);
    this.rig.head.quaternion
      .copy(this.scratch.setFromAxisAngle(Z_AXIS, headAngle))
      .multiply(this.headRest);

    // --- ears -------------------------------------------------------------
    this.earFlickTimer -= dt;
    if (this.earFlickTimer <= 0) {
      this.earFlick = 1;
      this.earFlickTimer = 3 + Math.random() * 5;
    }
    if (this.earFlick > 0) this.earFlick = Math.max(0, this.earFlick - dt / 0.45);
    const flick = Math.sin((1 - this.earFlick) * Math.PI) * 0.45;
    const earBack = graze * 0.35 + reactionArc * 0.5;
    // Ears swivel forwards/backwards (rotation about the head's z axis), not
    // sideways: the ear groups live in the head frame where +x is the nose.
    const earTilt = this.scratchEuler.set(0, 0, earBack + flick, 'XYZ');
    this.rig.earRight.quaternion.copy(this.scratch.setFromEuler(earTilt)).multiply(this.earRightRest);
    this.rig.earLeft.quaternion.copy(this.scratch.setFromEuler(earTilt)).multiply(this.earLeftRest);

    // --- tail -------------------------------------------------------------
    const swayAmplitude = 0.6 * (0.28 + moving * 0.12);
    const lift = gait.tailLift * moving;
    for (let i = 0; i < this.rig.tail.length; i++) {
      const segment = this.rig.tail[i];
      const lag = i * 0.35;
      // Sway about the segment's x axis (lateral); a rotation about y would only
      // spin the tail around its own length.
      const swayQuaternion = this.scratch.setFromAxisAngle(
        X_AXIS,
        swayAmplitude * Math.sin(this.tailClock * 1.15 - lag),
      );
      const liftQuaternion = this.scratchAlt.setFromAxisAngle(
        Z_AXIS,
        -lift * (0.55 - i * 0.1) + graze * 0.1 * i,
      );
      segment.quaternion
        .copy(swayQuaternion)
        .multiply(liftQuaternion)
        .multiply(this.tailRest[i]);
    }
  }

  dispose(): void {
    this.rig.dispose();
  }

  /** Debug helper used by tools/tests to inspect the rig hierarchy. */
  get group(): Group {
    return this.rig.root;
  }
}
