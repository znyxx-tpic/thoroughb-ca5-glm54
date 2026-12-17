import { describe, expect, it } from 'vitest';
import { forwardTwoBone, rotate2d, solveTwoBone } from '../horse/ik';

describe('two-bone IK', () => {
  it('solves a nearly straight leg', () => {
    const solution = solveTwoBone({ x: 0, y: 1 }, { x: 0, y: 0.02 }, 0.5, 0.5, 1);
    expect(Math.abs(solution.upper)).toBeLessThan(0.25);
    expect(Math.abs(solution.lower)).toBeLessThan(0.5);
    // And an almost fully extended one is even straighter.
    const extended = solveTwoBone({ x: 0, y: 1 }, { x: 0, y: 0.002 }, 0.5, 0.5, 1);
    expect(Math.abs(extended.upper)).toBeLessThan(0.1);
    expect(Math.abs(extended.lower)).toBeLessThan(0.2);
  });

  it('places the middle joint behind the hip-target line', () => {
    const hip = { x: 0, y: 1 };
    const target = { x: 0, y: 0.1 };
    const solution = solveTwoBone(hip, target, 0.6, 0.6, 1);
    const { joint } = forwardTwoBone(hip, 0.6, 0.6, solution);
    expect(joint.x).toBeGreaterThan(0);
    expect(joint.y).toBeGreaterThan(target.y);
    expect(joint.y).toBeLessThan(hip.y);
  });

  it('places the joint in front when bending the other way', () => {
    const hip = { x: 0, y: 1 };
    const target = { x: 0, y: 0.1 };
    const solution = solveTwoBone(hip, target, 0.6, 0.6, -1);
    const { joint } = forwardTwoBone(hip, 0.6, 0.6, solution);
    expect(joint.x).toBeLessThan(0);
  });

  it('reaches arbitrary targets exactly', () => {
    for (let i = 0; i < 200; i++) {
      const angle = (i / 200) * Math.PI * 2;
      const distance = 0.4 + (i % 7) * 0.08;
      const hip = { x: 0.2, y: 1.1 };
      const target = {
        x: hip.x + Math.cos(angle) * distance,
        y: hip.y + Math.sin(angle) * distance,
      };
      const solution = solveTwoBone(hip, target, 0.6, 0.45, 1);
      const { end } = forwardTwoBone(hip, 0.6, 0.45, solution);
      expect(end.x).toBeCloseTo(target.x, 9);
      expect(end.y).toBeCloseTo(target.y, 9);
    }
  });

  it('clamps unreachable targets instead of producing NaN', () => {
    const hip = { x: 0, y: 1 };
    const far = { x: 5, y: -3 };
    const solution = solveTwoBone(hip, far, 0.6, 0.45, 1);
    expect(Number.isFinite(solution.upper)).toBe(true);
    expect(Number.isFinite(solution.lower)).toBe(true);
    const { end } = forwardTwoBone(hip, 0.6, 0.45, solution);
    // The end effector sits on the maximum reach circle.
    expect(Math.hypot(end.x - hip.x, end.y - hip.y)).toBeGreaterThan(1.0499);
  });

  it('survives a target directly on the hip joint', () => {
    const solution = solveTwoBone({ x: 1, y: 2 }, { x: 1, y: 2 }, 0.6, 0.45, 1);
    expect(Number.isFinite(solution.upper)).toBe(true);
    expect(Number.isFinite(solution.lower)).toBe(true);
  });

  it('rotates points about the origin', () => {
    const rotated = rotate2d({ x: 1, y: 0 }, Math.PI / 2);
    expect(rotated.x).toBeCloseTo(0, 9);
    expect(rotated.y).toBeCloseTo(1, 9);
    const back = rotate2d(rotated, -Math.PI / 2);
    expect(back.x).toBeCloseTo(1, 9);
    expect(back.y).toBeCloseTo(0, 9);
  });
});
