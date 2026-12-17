import { vi } from 'vitest';

/**
 * Minimal stand-in for a 2D canvas so the procedural texture generators can be
 * executed in Node (no DOM, no WebGL). Drawing calls are no-ops; pixel buffers
 * are zero-filled.
 */
export function installCanvasMock(): void {
  const gradient = { addColorStop() {} };
  const image = (width: number, height: number) => ({
    data: new Uint8ClampedArray(Math.max(1, width * height * 4)),
    width,
    height,
  });
  const context = new Proxy<Record<string, unknown>>({}, {
    get(target, property: string) {
      if (property in target) return target[property];
      if (property === 'getImageData') {
        return (_x: number, _y: number, width: number, height: number) => image(width, height);
      }
      if (property === 'createImageData') {
        return (width: number, height: number) => image(width, height);
      }
      if (property === 'createLinearGradient' || property === 'createRadialGradient') {
        return () => gradient;
      }
      return () => undefined;
    },
    set(target, property: string, value) {
      target[property] = value;
      return true;
    },
  });

  vi.stubGlobal('document', {
    createElement(tag: string) {
      if (tag !== 'canvas') throw new Error(`unsupported element in tests: ${tag}`);
      return {
        width: 0,
        height: 0,
        getContext(type: string) {
          return type === '2d' ? context : null;
        },
      };
    },
  });
}
