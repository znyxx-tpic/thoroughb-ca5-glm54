import { describe, expect, it } from 'vitest';
import { FETLOCK_HEIGHT, LEGS, legReach } from '../horse/anatomy';
import {
  GAITS,
  GAIT_ORDER,
  GAIT_SPEED_RANGE,
  footfallOrder,
  frequencyForSpeed,
  isStance,
  legCyclePhase,
  strideForSpeed,
  type GaitDef,
} from '../horse/gaits';
import {
  bodyDrop,
  bodyMotion,
  bodyToWorld,
  hoofLift,
  hoofRestTarget,
  hoofTravel,
  legForward,
  solvePose,
} from '../horse/pose';

const MOVING_GAITS = ['walk', 'trot', 'canter', 'gallop'] as const;

describe('hoof travel', () => {
  it('moves backwards at exactly the body speed during stance', () => {
    for (const name of MOVING_GAITS) {
      const gait = GAITS[name];
      const speed = 2.5;
      const stride = strideForSpeed(gait, speed);
      const frequency = frequencyForSpeed(gait, speed);
      const start = 0.05;
      const end = Math.min(gait.duty - 0.01, start + 0.2);
      const travelStart = hoofTravel(gait, start, stride);
      const travelEnd = hoofTravel(gait, end, stride);
      const expected = -speed * ((end - start) / frequency);
      expect(travelEnd - travelStart).toBeCloseTo(expected, 9);
    }
  });

  it('returns to the front of the stride by the end of the swing', () => {
    for (const name of MOVING_GAITS) {
      const gait = GAITS[name];
      const stride = strideForSpeed(gait, 2);
      const atLiftoff = hoofTravel(gait, gait.duty, stride);
      const beforeTouchdown = hoofTravel(gait, 0.9999, stride);
      expect(atLiftoff).toBeLessThan(0);
      expect(beforeTouchdown).toBeGreaterThan(0);
      // Swing travel matches stance travel, so the stride closes.
      expect(beforeTouchdown - atLiftoff).toBeCloseTo(stride * gait.duty, 6);
    }
  });

  it('lifts the hoof only during the swing phase', () => {
    for (const name of MOVING_GAITS) {
      const gait = GAITS[name];
      expect(hoofLift(gait, 0)).toBe(0);
      expect(hoofLift(gait, gait.duty / 2)).toBe(0);
      expect(hoofLift(gait, gait.duty + 0.001)).toBeGreaterThan(0);
      expect(hoofLift(gait, (gait.duty + 1) / 2)).toBeGreaterThan(0.9);
      // The hoof approaches the ground smoothly at the end of the swing.
      expect(hoofLift(gait, 0.999)).toBeLessThan(0.03);
    }
  });
});

describe('leg reach', () => {
  it('gives every leg a realistic rest span', () => {
    for (const spec of LEGS) {
      const span = Math.hypot(spec.footRestX, spec.hip.y - FETLOCK_HEIGHT);
      const reach = legReach(spec);
      // Slightly longer than the rest span: a natural, nearly straight leg.
      expect(reach / span).toBeGreaterThan(1.01);
      // Hind legs are more folded (stifle/hock zig-zag) than front legs.
      expect(reach / span).toBeLessThan(spec.index < 2 ? 1.1 : 1.25);
      expect(spec.footLen).toBeCloseTo(FETLOCK_HEIGHT, 6);
    }
  });

  it('drops the body when a planted hoof would otherwise overextend', () => {
    const gait = GAITS.gallop;
    // A long stride (the stance then reaches 1.14 m) stretches the front legs
    // beyond their reach at the start/end of the stance phase.
    const stride = 5.2;
    let maxDrop = 0;
    for (let i = 0; i < 200; i++) {
      const phases = gait.offsets.map((_, leg) => legCyclePhase(gait, leg, i / 200));
      maxDrop = Math.max(maxDrop, bodyDrop(LEGS, gait, phases, stride, 0, 0));
    }
    expect(maxDrop).toBeGreaterThan(0.02);
    expect(maxDrop).toBeLessThanOrEqual(0.2);
  });

  it('needs no drop when standing', () => {
    expect(bodyDrop(LEGS, GAITS.idle, [0, 0, 0, 0], 0, 0, 0)).toBe(0);
  });
});

describe('planted hooves stay planted', () => {
  it('keeps every stance hoof exactly on its planted target', () => {
    for (const name of MOVING_GAITS) {
      const gait = GAITS[name];
      for (const speed of [1, 2.5, 4, 6, 9, 12]) {
        const stride = strideForSpeed(gait, speed);
        const samples = 240;

        for (let i = 0; i <= samples; i++) {
          const cyclePhase = (i / samples) % 1;
          const { body, legs } = solvePose(LEGS, gait, cyclePhase, speed, stride);
          for (const leg of legs) {
            if (!leg.stance) continue;
            const spec = LEGS[leg.index];
            const phase = legCyclePhase(gait, leg.index, cyclePhase);
            const rest = hoofRestTarget(spec, gait, phase, stride);
            const { end } = legForward(spec, leg);
            // Body-local -> root frame must land exactly on the planted target.
            const root = bodyToWorld(end, body);
            expect(root.x).toBeCloseTo(rest.x, 6);
            expect(root.y).toBeCloseTo(rest.y, 6);
            // The hoof sole sits on the ground.
            expect(leg.hoofY).toBeGreaterThanOrEqual(-1e-6);
            expect(leg.hoofY).toBeLessThanOrEqual(1e-6);
            expect(leg.fetlockY).toBeCloseTo(FETLOCK_HEIGHT, 9);
          }
        }
      }
    }
  });

  it('reaches every hoof target exactly (no floating hooves)', () => {
    for (const name of MOVING_GAITS) {
      const gait = GAITS[name];
      const speed = 3;
      const stride = strideForSpeed(gait, speed);
      for (let i = 0; i < 360; i++) {
        const cyclePhase = i / 360;
        const { legs } = solvePose(LEGS, gait, cyclePhase, speed, stride);
        for (const leg of legs) {
          const spec = LEGS[leg.index];
          const { end } = legForward(spec, leg);
          expect(end.x).toBeCloseTo(leg.target.x, 6);
          expect(end.y).toBeCloseTo(leg.target.y, 6);
        }
      }
    }
  });

  it('never lifts a stance hoof off the ground', () => {
    for (const name of MOVING_GAITS) {
      const gait = GAITS[name];
      const stride = strideForSpeed(gait, 2);
      for (let i = 0; i < 200; i++) {
        const cyclePhase = i / 200;
        const { legs } = solvePose(LEGS, gait, cyclePhase, 2, stride);
        for (const leg of legs) {
          if (leg.stance) {
            expect(leg.lift).toBe(0);
            expect(leg.fetlockY).toBeCloseTo(FETLOCK_HEIGHT, 9);
          } else {
            expect(leg.lift).toBeGreaterThanOrEqual(0);
          }
        }
      }
    }
  });

  it('produces finite angles for every gait and phase', () => {
    for (const name of GAIT_ORDER) {
      const gait = GAITS[name];
      const stride = strideForSpeed(gait, 3);
      for (let i = 0; i < 72; i++) {
        const { body, legs } = solvePose(LEGS, gait, i / 72, 3, stride);
        expect(Number.isFinite(body.y)).toBe(true);
        expect(Number.isFinite(body.pitch)).toBe(true);
        for (const leg of legs) {
          expect(Number.isFinite(leg.upper)).toBe(true);
          expect(Number.isFinite(leg.lower)).toBe(true);
          expect(Number.isFinite(leg.foot)).toBe(true);
        }
      }
    }
  });

  it('keeps the hoof above the ground throughout the swing', () => {
    for (const name of MOVING_GAITS) {
      const gait = GAITS[name];
      const stride = strideForSpeed(gait, 4);
      for (let i = 0; i < 360; i++) {
        const cyclePhase = i / 360;
        const { legs } = solvePose(LEGS, gait, cyclePhase, 4, stride);
        for (const leg of legs) {
          if (!leg.stance) {
            expect(leg.hoofY).toBeGreaterThan(-0.02);
          }
        }
      }
    }
  });

  it('alternates stance and swing for every leg over a cycle', () => {
    for (const name of MOVING_GAITS) {
      const gait = GAITS[name];
      const stride = strideForSpeed(gait, 2);
      let stanceCount = 0;
      let swingCount = 0;
      for (let i = 0; i < 100; i++) {
        const { legs } = solvePose(LEGS, gait, i / 100, 2, stride);
        for (const leg of legs) {
          if (isStance(gait, legCyclePhase(gait, leg.index, i / 100))) {
            stanceCount++;
          } else {
            swingCount++;
          }
        }
      }
      expect(stanceCount).toBeGreaterThan(0);
      expect(swingCount).toBeGreaterThan(0);
      expect(stanceCount + swingCount).toBe(400);
    }
  });

  it('touches the hooves down in the declared order in the solved pose', () => {
    // Derived from the stance flags of `solvePose` itself, not from the phase
    // helper, so the rendered footfall cannot drift from `footfallOrder`.
    for (const name of MOVING_GAITS) {
      const gait = GAITS[name];
      const samples = 1000;
      const stride = strideForSpeed(gait, 3);
      const stance = Array.from({ length: samples }, (_, s) =>
        solvePose(LEGS, gait, s / samples, 3, stride).legs.map((leg) => leg.stance),
      );
      const touchdown = (leg: number): number => {
        for (let s = 0; s < samples; s++) {
          if (stance[s][leg] && !stance[(s - 1 + samples) % samples][leg]) return s / samples;
        }
        return Number.NaN;
      };
      expect([0, 1, 2, 3].sort((a, b) => touchdown(a) - touchdown(b))).toEqual(
        footfallOrder(gait),
      );
    }
  });

  it('has the documented suspension phases in the solved pose', () => {
    const airborneFraction = (gait: GaitDef): number => {
      const samples = 1000;
      const stride = strideForSpeed(gait, 3);
      let airborne = 0;
      for (let s = 0; s < samples; s++) {
        if (!solvePose(LEGS, gait, s / samples, 3, stride).legs.some((leg) => leg.stance)) {
          airborne += 1;
        }
      }
      return airborne / samples;
    };
    expect(airborneFraction(GAITS.walk)).toBe(0);
    expect(airborneFraction(GAITS.gallop)).toBeGreaterThan(0.15);
  });

  it('folds a swinging leg no tighter than its bones allow', () => {
    // An extreme lift would pull the fetlock closer to the shoulder than the
    // folded bones can reach; the target is then pulled out to the fold limit.
    const gait = { ...GAITS.gallop, lift: 0.7 };
    const stride = strideForSpeed(gait, 11);
    let clamped = 0;
    for (let i = 0; i < 360; i++) {
      for (const leg of solvePose(LEGS, gait, i / 360, 11, stride).legs) {
        const spec = LEGS[leg.index];
        const span = Math.hypot(leg.target.x - leg.hip.x, leg.target.y - leg.hip.y);
        expect(span).toBeGreaterThanOrEqual(Math.abs(spec.upperLen - spec.lowerLen));
        const { end } = legForward(spec, leg);
        expect(end.x).toBeCloseTo(leg.target.x, 6);
        expect(end.y).toBeCloseTo(leg.target.y, 6);
        if (leg.lift > 0.9 && span < Math.abs(spec.upperLen - spec.lowerLen) + 1e-3) clamped += 1;
      }
    }
    expect(clamped).toBeGreaterThan(0);
  });

  it('keeps a reach reserve at the top gallop speed', () => {
    const gait = GAITS.gallop;
    const speed = GAIT_SPEED_RANGE.gallop[1];
    const stride = strideForSpeed(gait, speed);
    let maxDrop = 0;
    for (let i = 0; i < 360; i++) {
      const cyclePhase = i / 360;
      const motion = bodyMotion(gait, cyclePhase, speed);
      const phases = gait.offsets.map((_, leg) => legCyclePhase(gait, leg, cyclePhase));
      maxDrop = Math.max(maxDrop, bodyDrop(LEGS, gait, phases, stride, motion.pitch, motion.y));
      // Every target stays exactly reachable (no IK clamp) at the top speed.
      for (const leg of solvePose(LEGS, gait, cyclePhase, speed, stride).legs) {
        const spec = LEGS[leg.index];
        const { end } = legForward(spec, leg);
        expect(end.x).toBeCloseTo(leg.target.x, 6);
        expect(end.y).toBeCloseTo(leg.target.y, 6);
      }
    }
    // A small body sink (measured: ≈0.09 m): the body only lowers as far as the
    // farthest hoof needs; the foreleg is fully extended at touchdown, as in a
    // real gallop.
    expect(maxDrop).toBeLessThanOrEqual(0.1);
  });
});
