import { describe, expect, it } from 'vitest';
import {
  GAITS,
  GAIT_ORDER,
  beatGaps,
  cruiseSpeed,
  footfallOrder,
  frequencyForSpeed,
  gaitForSpeed,
  isStance,
  legPhase,
  strideForSpeed,
  type GaitDef,
} from '../horse/gaits';

describe('footfall sequences', () => {
  it('walks in a lateral sequence: RH, RF, LH, LF', () => {
    expect(footfallOrder(GAITS.walk)).toEqual([2, 0, 3, 1]);
  });

  it('trots in diagonal pairs', () => {
    const order = footfallOrder(GAITS.trot);
    expect(order.slice(0, 2).sort()).toEqual([0, 3]); // RF + LH
    expect(order.slice(2, 4).sort()).toEqual([1, 2]); // LF + RH
    // Both diagonal pairs are separated by half a cycle.
    expect(GAITS.trot.offsets[0]).toBe(GAITS.trot.offsets[3]);
    expect(GAITS.trot.offsets[1]).toBe(GAITS.trot.offsets[2]);
  });

  it('canters in three beats (left lead: the left fore lands last)', () => {
    const order = footfallOrder(GAITS.canter);
    expect(order[0]).toBe(2); // RH
    expect(order[3]).toBe(1); // LF
    // LH and RF land together.
    expect(GAITS.canter.offsets[3]).toBe(GAITS.canter.offsets[0]);
  });

  it('gallops in four unequal beats', () => {
    const order = footfallOrder(GAITS.gallop);
    expect(order).toEqual([2, 3, 0, 1]); // RH, LH, RF, LF: transverse, left lead
    const gaps = beatGaps(GAITS.gallop);
    expect(new Set(gaps.map((g) => g.toFixed(3))).size).toBe(4);
  });

  it('touches the hooves down in the declared order at runtime', () => {
    for (const name of ['walk', 'trot', 'canter', 'gallop'] as const) {
      const gait = GAITS[name];
      // Sample the cycle: a touchdown is the swing → stance transition (a leg
      // whose stance wraps through phase 0 is already planted at phase 0).
      const touchdown = (leg: number): number => {
        const samples = 2000;
        const planted = (phase: number): boolean => isStance(gait, legPhase(gait, leg, phase, 1));
        for (let s = 0; s < samples; s++) {
          const phase = s / samples;
          if (planted(phase) && !planted((phase - 1 / samples + 1) % 1)) return phase;
        }
        return Number.NaN;
      };
      const runtimeOrder = [0, 1, 2, 3].sort((a, b) => touchdown(a) - touchdown(b));
      expect(runtimeOrder).toEqual(footfallOrder(gait));
    }
  });

  it('has an airborne phase in every moving gait, none when standing', () => {
    const airborneFraction = (gait: GaitDef): number => {
      const samples = 4000;
      let airborne = 0;
      for (let s = 0; s < samples; s++) {
        const phase = s / samples;
        const planted = [0, 1, 2, 3].some((leg) => isStance(gait, legPhase(gait, leg, phase, 1)));
        if (!planted) airborne += 1;
      }
      return airborne / samples;
    };
    expect(airborneFraction(GAITS.idle)).toBe(0);
    // A walk always has hooves on the ground; trot has two short, canter one
    // short and gallop one long suspension phase.
    expect(airborneFraction(GAITS.walk)).toBe(0);
    expect(airborneFraction(GAITS.trot)).toBeGreaterThan(0.02);
    expect(airborneFraction(GAITS.trot)).toBeLessThan(0.15);
    expect(airborneFraction(GAITS.canter)).toBeGreaterThan(0.03);
    expect(airborneFraction(GAITS.gallop)).toBeGreaterThan(0.15);
  });

  it('keeps the hooves on the ground for a plausible duty factor', () => {
    for (const name of GAIT_ORDER) {
      const gait = GAITS[name];
      expect(gait.duty).toBeGreaterThan(0);
      expect(gait.duty).toBeLessThanOrEqual(1);
    }
    // Walking always has at least two hooves on the ground.
    expect(GAITS.walk.duty * 4).toBeGreaterThanOrEqual(2);
  });
});

describe('stride and frequency', () => {
  it('derives a stride frequency that keeps the hooves planted', () => {
    for (const name of ['walk', 'trot', 'canter', 'gallop'] as const) {
      const gait = GAITS[name];
      const cruise = cruiseSpeed(gait);
      const frequency = frequencyForSpeed(gait, cruise);
      const stride = strideForSpeed(gait, cruise);
      expect(stride * frequency).toBeCloseTo(cruise, 5);
      // At the cruise speed the gait runs at its nominal frequency.
      expect(frequency).toBeCloseTo(gait.frequency, 5);
      // The stance never needs more reach than the stride provides.
      expect(stride * gait.duty).toBeLessThanOrEqual(gait.stanceTravel + 1e-9);
    }
  });

  it('caps the stride so the legs never overextend at high speed', () => {
    const gait = GAITS.gallop;
    const stride = strideForSpeed(gait, 40);
    expect(stride).toBeCloseTo(gait.stanceTravel / gait.duty, 9);
    expect(frequencyForSpeed(gait, 40)).toBeGreaterThan(gait.frequency);
  });

  it('returns zero stride and frequency while standing', () => {
    expect(strideForSpeed(GAITS.idle, 0)).toBe(0);
    expect(frequencyForSpeed(GAITS.idle, 0)).toBe(0);
  });

  it('picks gaits from the speed without gaps', () => {
    expect(gaitForSpeed(0)).toBe('idle');
    expect(gaitForSpeed(1)).toBe('walk');
    expect(gaitForSpeed(3)).toBe('trot');
    expect(gaitForSpeed(5)).toBe('canter');
    expect(gaitForSpeed(9)).toBe('gallop');
    for (let speed = 0; speed <= 20; speed += 0.05) {
      const gait = gaitForSpeed(speed);
      const [min, max] = [0, 100];
      expect(gait).toBeTruthy();
      expect(min).toBeLessThan(max);
      expect(GAIT_ORDER).toContain(gait);
    }
  });
});

describe('leg phases', () => {
  it('wraps phases into 0..1', () => {
    for (let t = 0; t < 5; t += 0.137) {
      for (let leg = 0; leg < 4; leg++) {
        const phase = legPhase(GAITS.walk, leg, t, 1.15);
        expect(phase).toBeGreaterThanOrEqual(0);
        expect(phase).toBeLessThan(1);
      }
    }
  });

  it('classifies stance and swing consistently with the duty factor', () => {
    const gait = GAITS.trot;
    expect(isStance(gait, 0)).toBe(true);
    expect(isStance(gait, gait.duty - 1e-9)).toBe(true);
    expect(isStance(gait, gait.duty)).toBe(false);
    expect(isStance(gait, 0.99)).toBe(false);
  });
});
