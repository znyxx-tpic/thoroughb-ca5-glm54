/**
 * Gait definitions and phase helpers.
 *
 * Footfall sequences follow Hildebrand's gait analysis (legs 0..3 = right fore,
 * left fore, right hind, left hind):
 *  - walk:  lateral sequence RH → RF → LH → LF (duty factor ~0.62)
 *  - trot:  diagonal pairs RF+LH / LF+RH (duty factor ~0.45)
 *  - canter (left lead): RH → RF+LH → LF (duty factor ~0.33)
 *  - gallop (left lead): RH → LH → RF → LF, four unequal beats (duty ~0.22)
 */

export type GaitName = 'idle' | 'walk' | 'trot' | 'canter' | 'gallop';

export interface GaitDef {
  readonly name: GaitName;
  readonly label: string;
  /** Duty factor: fraction of the stride cycle a hoof is on the ground. */
  readonly duty: number;
  /** Phase offsets (0..1 of the cycle) at which each hoof touches down: legs 0..3. */
  readonly offsets: readonly [number, number, number, number];
  /** Distance the body travels while a hoof is planted (metres). */
  readonly stanceTravel: number;
  /** Nominal stride frequency in Hz at the cruise speed. */
  readonly frequency: number;
  /** Hoof lift during the swing phase (metres). */
  readonly lift: number;
  /** Vertical body oscillation amplitude (metres). */
  readonly bob: number;
  /** Body oscillations per stride: 2 for two-beat gaits, 1 for canter/gallop. */
  readonly bobCycles: 1 | 2;
  /** Body pitch oscillation amplitude (radians). */
  readonly pitch: number;
  /** Body roll oscillation amplitude (radians). */
  readonly roll: number;
  /** Head nod amplitude (radians). */
  readonly headBob: number;
  /** Tail lift: 0 = hanging, 1 = streaming back at full gallop. */
  readonly tailLift: number;
  /** Neck arch: 0 = neutral, positive = collected, negative = stretched. */
  readonly neckArch: number;
}

export const GAITS: Record<GaitName, GaitDef> = {
  idle: {
    name: 'idle',
    label: 'Standing',
    duty: 1,
    offsets: [0, 0.5, 0.25, 0.75],
    stanceTravel: 0,
    frequency: 0,
    lift: 0,
    bob: 0.004,
    bobCycles: 1,
    pitch: 0,
    roll: 0,
    headBob: 0,
    tailLift: 0,
    neckArch: 0,
  },
  walk: {
    name: 'walk',
    label: 'Walk',
    duty: 0.62,
    offsets: [0.25, 0.75, 0, 0.5],
    stanceTravel: 0.72,
    frequency: 1.15,
    lift: 0.1,
    bob: 0.012,
    bobCycles: 2,
    pitch: 0.012,
    roll: 0.02,
    headBob: 0.05,
    tailLift: 0,
    neckArch: 0,
  },
  trot: {
    name: 'trot',
    label: 'Trot',
    duty: 0.45,
    offsets: [0, 0.5, 0.5, 0],
    stanceTravel: 0.95,
    frequency: 1.35,
    lift: 0.22,
    bob: 0.028,
    bobCycles: 2,
    pitch: 0.018,
    roll: 0.004,
    headBob: 0.07,
    tailLift: 0.1,
    neckArch: 0.04,
  },
  canter: {
    name: 'canter',
    label: 'Canter',
    // Three beats with a brief suspension (~5 % of the cycle).
    duty: 0.33,
    offsets: [0.3, 0.62, 0, 0.3],
    stanceTravel: 1.15,
    frequency: 1.65,
    lift: 0.3,
    bob: 0.05,
    bobCycles: 1,
    pitch: 0.035,
    roll: 0.01,
    headBob: 0.09,
    tailLift: 0.35,
    neckArch: 0.02,
  },
  gallop: {
    name: 'gallop',
    label: 'Gallop',
    // Four unequal beats and a suspension phase of ~19 % of the cycle (duty 0.22
    // for four legs, with the largest gap after the lead foreleg lifts off).
    duty: 0.22,
    offsets: [0.42, 0.64, 0, 0.15],
    // 0.95 m gives a natural stride of 4.3 m (≈2.55 Hz at the top speed of 11 m/s;
    // real gallops run at 2.2–2.5 Hz). The body sink that keeps the farthest hoof
    // reachable stays below 0.1 m; the foreleg is fully extended at touchdown,
    // as in a real gallop.
    stanceTravel: 0.95,
    frequency: 2.1,
    lift: 0.38,
    bob: 0.08,
    bobCycles: 1,
    pitch: 0.05,
    roll: 0.012,
    headBob: 0.12,
    tailLift: 0.85,
    neckArch: -0.18,
  },
};

export const GAIT_ORDER: readonly GaitName[] = ['idle', 'walk', 'trot', 'canter', 'gallop'];

/** Upper speed bound (m/s) for each gait; the gait is picked from the current speed. */
export const GAIT_SPEED_RANGE: Record<GaitName, readonly [number, number]> = {
  idle: [0, 0.05],
  walk: [0.05, 1.9],
  trot: [1.9, 3.9],
  canter: [3.9, 6.6],
  gallop: [6.6, 11],
};

export function gaitForSpeed(speed: number): GaitName {
  for (const name of GAIT_ORDER) {
    const [min, max] = GAIT_SPEED_RANGE[name];
    if (speed >= min && speed < max) return name;
  }
  return 'gallop';
}

/** Cruise speed of a gait (m/s): the speed at which it runs at its nominal frequency. */
export function cruiseSpeed(gait: GaitDef): number {
  return gait.frequency * (gait.stanceTravel / gait.duty);
}

/**
 * Stride length for a given speed. Capped at the gait's natural stride so the
 * hooves never have to reach further than the legs allow; above the cruise
 * speed the stride frequency rises instead.
 */
export function strideForSpeed(gait: GaitDef, speed: number): number {
  if (gait.duty >= 1 || gait.frequency <= 0) return 0;
  const natural = gait.stanceTravel / gait.duty;
  return Math.min(speed / gait.frequency, natural);
}

/** Stride frequency (Hz) that keeps the hooves planted at the given speed. */
export function frequencyForSpeed(gait: GaitDef, speed: number): number {
  const stride = strideForSpeed(gait, speed);
  return stride > 1e-6 ? speed / stride : 0;
}

/**
 * Phase (0..1) of a leg's own stride cycle at a given cycle phase. A hoof
 * touches down when the cycle phase equals its offset, so the leg phase counts
 * *from* its own touchdown (stance for phase < duty).
 */
export function legCyclePhase(gait: GaitDef, leg: number, cyclePhase: number): number {
  const raw = cyclePhase - gait.offsets[leg];
  return raw - Math.floor(raw);
}

/** Phase (0..1) of a leg's stride cycle at absolute time `t`. */
export function legPhase(gait: GaitDef, leg: number, t: number, frequency: number): number {
  return legCyclePhase(gait, leg, t * frequency);
}

/** True while the hoof is on the ground. */
export function isStance(gait: GaitDef, phase: number): boolean {
  return phase < gait.duty;
}

/**
 * Touchdown order of the four hooves, derived from the phase offsets.
 * Used by the tests to verify the footfall sequences.
 */
export function footfallOrder(gait: GaitDef): number[] {
  return gait.offsets
    .map((offset, leg) => ({ leg, offset }))
    .sort((a, b) => a.offset - b.offset)
    .map((entry) => entry.leg);
}

/** Smallest phase gap between consecutive touchdowns (0..1), for beat separation tests. */
export function beatGaps(gait: GaitDef): number[] {
  const sorted = [...gait.offsets].sort((a, b) => a - b);
  const gaps: number[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const next = i + 1 === sorted.length ? sorted[0] + 1 : sorted[i + 1];
    gaps.push(next - sorted[i]);
  }
  return gaps;
}
