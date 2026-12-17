/**
 * requestAnimationFrame loop with a clamped delta time so tab switches and
 * slow frames never produce huge integration steps.
 */

export interface Loop {
  stop(): void;
}

export function startLoop(frame: (dt: number, elapsed: number) => void): Loop {
  let handle = 0;
  let last = performance.now();
  let elapsed = 0;

  const tick = (now: number) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    elapsed += dt;
    frame(dt, elapsed);
    handle = requestAnimationFrame(tick);
  };

  handle = requestAnimationFrame(tick);
  return {
    stop() {
      cancelAnimationFrame(handle);
    },
  };
}
