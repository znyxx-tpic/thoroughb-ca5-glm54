/**
 * Two-bone inverse kinematics in the sagittal (x/y) plane.
 *
 * The rest orientation of both bones points straight down (-y). Rotations are
 * about the z axis. `bend = -1` places the middle joint behind the hip→target
 * line (−x: elbow and hock), `+1` in front of it (+x: knee/stifle direction).
 */

export interface IkSolution {
  /** Rotation of the upper bone about z, radians. */
  upper: number;
  /** Local rotation of the lower bone relative to the upper bone, radians. */
  lower: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

const EPS = 1e-9;

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function solveTwoBone(
  hip: Vec2,
  target: Vec2,
  upperLen: number,
  lowerLen: number,
  bend: 1 | -1,
): IkSolution {
  let dx = target.x - hip.x;
  let dy = target.y - hip.y;
  const rawDistance = Math.hypot(dx, dy);

  if (rawDistance < EPS) {
    dx = 0;
    dy = -1;
  } else {
    dx /= rawDistance;
    dy /= rawDistance;
  }

  // Clamp the target onto the reachable annulus.
  const distance = clamp(
    rawDistance,
    Math.abs(upperLen - lowerLen) + EPS,
    upperLen + lowerLen - EPS,
  );

  // Law of cosines: angle at the hip between the upper bone and the target line.
  const cosA = clamp(
    (upperLen * upperLen + distance * distance - lowerLen * lowerLen) /
      (2 * upperLen * distance),
    -1,
    1,
  );
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  // Unit normal pointing to the side where the middle joint sits.
  const nx = -bend * dy;
  const ny = bend * dx;

  // Middle joint position.
  const jointX = hip.x + upperLen * (dx * cosA + nx * sinA);
  const jointY = hip.y + upperLen * (dy * cosA + ny * sinA);

  // Clamped target position (equals the requested target when reachable).
  const endX = hip.x + dx * distance;
  const endY = hip.y + dy * distance;

  const upperX = (jointX - hip.x) / upperLen;
  const upperY = (jointY - hip.y) / upperLen;

  let lowerX = endX - jointX;
  let lowerY = endY - jointY;
  const lowerMagnitude = Math.hypot(lowerX, lowerY) || 1;
  lowerX /= lowerMagnitude;
  lowerY /= lowerMagnitude;

  const upper = Math.atan2(upperX, -upperY);
  const cross = upperX * lowerY - upperY * lowerX;
  const dot = upperX * lowerX + upperY * lowerY;
  const lower = Math.atan2(cross, dot);

  return { upper, lower };
}

/** Forward kinematics: joint and end-effector positions for a solved leg. */
export function forwardTwoBone(
  hip: Vec2,
  upperLen: number,
  lowerLen: number,
  solution: IkSolution,
): { joint: Vec2; end: Vec2 } {
  const jointX = hip.x + upperLen * Math.sin(solution.upper);
  const jointY = hip.y - upperLen * Math.cos(solution.upper);
  const total = solution.upper + solution.lower;
  const endX = jointX + lowerLen * Math.sin(total);
  const endY = jointY - lowerLen * Math.cos(total);
  return { joint: { x: jointX, y: jointY }, end: { x: endX, y: endY } };
}

/** 2D rotation of a point about the origin by `angle` radians. */
export function rotate2d(point: Vec2, angle: number): Vec2 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: point.x * c - point.y * s, y: point.x * s + point.y * c };
}
