/**
 * Procedural canvas textures. Everything is generated at runtime, so the
 * repository ships no binary assets.
 */

import {
  CanvasTexture,
  RepeatWrapping,
  SRGBColorSpace,
  NoColorSpace,
  type Texture,
} from 'three';

function makeCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  return { canvas, ctx };
}

function hashRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function shade(hex: string, amount: number): string {
  const value = parseInt(hex.replace('#', ''), 16);
  const r = Math.max(0, Math.min(255, ((value >> 16) & 255) + amount));
  const g = Math.max(0, Math.min(255, ((value >> 8) & 255) + amount));
  const b = Math.max(0, Math.min(255, (value & 255) + amount));
  return `rgb(${r},${g},${b})`;
}

function finishTexture(
  canvas: HTMLCanvasElement,
  colorSpace: typeof SRGBColorSpace | typeof NoColorSpace,
  repeat: number,
): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = colorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

export interface CoatTextureOptions {
  base: string;
  dapple: boolean;
  seed: number;
}

/** Coat colour map with subtle speckle and optional dapples. */
export function createCoatTexture(options: CoatTextureOptions): CanvasTexture {
  const size = 512;
  const { canvas, ctx } = makeCanvas(size, size);
  const random = hashRandom(options.seed);

  ctx.fillStyle = options.base;
  ctx.fillRect(0, 0, size, size);

  // Fine speckle: individual hairs catching the light.
  for (let i = 0; i < 9000; i++) {
    const x = random() * size;
    const y = random() * size;
    const light = random() > 0.5;
    ctx.fillStyle = light
      ? `rgba(255,255,255,${0.02 + random() * 0.05})`
      : `rgba(0,0,0,${0.02 + random() * 0.05})`;
    ctx.fillRect(x, y, 1 + random() * 2, 1 + random() * 2);
  }

  // Soft mottling for a natural, non-uniform coat.
  for (let i = 0; i < 90; i++) {
    const x = random() * size;
    const y = random() * size;
    const radius = 20 + random() * 70;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    const light = random() > 0.5;
    gradient.addColorStop(0, light ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.035)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  if (options.dapple) {
    for (let i = 0; i < 55; i++) {
      const x = random() * size;
      const y = random() * size;
      const radius = 12 + random() * 26;
      const gradient = ctx.createRadialGradient(x, y, radius * 0.2, x, y, radius);
      gradient.addColorStop(0, 'rgba(255,255,255,0.16)');
      gradient.addColorStop(0.75, 'rgba(255,255,255,0.05)');
      gradient.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return finishTexture(canvas, SRGBColorSpace, 2);
}

/** Greyscale bump map used for fur / skin micro relief. */
export function createBumpTexture(seed: number): CanvasTexture {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size, size);
  const random = hashRandom(seed);
  const image = ctx.createImageData(size, size);
  for (let i = 0; i < image.data.length; i += 4) {
    // Blurred noise: average a few random samples for a soft, organic grain.
    const value =
      (random() + random() + random() + random()) * 63.75 + random() * 20;
    image.data[i] = value;
    image.data[i + 1] = value;
    image.data[i + 2] = value;
    image.data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  const texture = finishTexture(canvas, NoColorSpace, 6);
  return texture;
}

/** Streaky, transparent hair texture for mane and tail ribbons. */
export function createHairTexture(color: string, seed: number): CanvasTexture {
  const width = 256;
  const height = 256;
  const { canvas, ctx } = makeCanvas(width, height);
  const random = hashRandom(seed);
  ctx.clearRect(0, 0, width, height);

  for (let i = 0; i < 420; i++) {
    const x = random() * width;
    const wobble = (random() - 0.5) * 26;
    const length = height * (0.55 + random() * 0.45);
    const lightness = (random() - 0.5) * 40;
    ctx.strokeStyle = shade(color, lightness);
    ctx.globalAlpha = 0.45 + random() * 0.55;
    ctx.lineWidth = 0.8 + random() * 2.2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(
      x + wobble,
      length * 0.35,
      x - wobble * 0.6,
      length * 0.7,
      x + wobble * 0.3,
      length,
    );
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Grass ground texture. */
export function createGrassTexture(seed: number): CanvasTexture {
  const size = 512;
  const { canvas, ctx } = makeCanvas(size, size);
  const random = hashRandom(seed);

  ctx.fillStyle = '#5d7a3c';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 260; i++) {
    const x = random() * size;
    const y = random() * size;
    const radius = 15 + random() * 60;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    const dark = random() > 0.45;
    gradient.addColorStop(0, dark ? 'rgba(38,58,26,0.35)' : 'rgba(140,168,88,0.28)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let i = 0; i < 5000; i++) {
    const x = random() * size;
    const y = random() * size;
    ctx.strokeStyle = random() > 0.5 ? 'rgba(150,180,95,0.35)' : 'rgba(45,68,30,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (random() - 0.5) * 4, y - 2 - random() * 5);
    ctx.stroke();
  }

  return finishTexture(canvas, SRGBColorSpace, 48);
}

/** Weathered wood for the fence. */
export function createWoodTexture(seed: number): CanvasTexture {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size, size);
  const random = hashRandom(seed);

  ctx.fillStyle = '#6b4f34';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 240; i++) {
    const y = random() * size;
    ctx.strokeStyle = random() > 0.5 ? 'rgba(45,30,18,0.35)' : 'rgba(160,125,85,0.25)';
    ctx.lineWidth = 0.6 + random() * 2.4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(size * 0.3, y + (random() - 0.5) * 8, size * 0.7, y + (random() - 0.5) * 8, size, y);
    ctx.stroke();
  }
  return finishTexture(canvas, SRGBColorSpace, 1);
}

/** Soft radial sprite used for the sun disc and its halo. */
export function createSunTexture(): Texture {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size, size);
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,252,238,1)');
  gradient.addColorStop(0.12, 'rgba(255,244,214,0.95)');
  gradient.addColorStop(0.3, 'rgba(255,220,160,0.35)');
  gradient.addColorStop(0.6, 'rgba(255,200,140,0.08)');
  gradient.addColorStop(1, 'rgba(255,190,120,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** Vertical sky gradient, mapped onto a back-sided sphere. */
export function createSkyTexture(): Texture {
  const width = 64;
  const height = 512;
  const { canvas, ctx } = makeCanvas(width, height);
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  // Canvas top = zenith, canvas middle = horizon (sphere v = 0.5): the warm
  // glow has to sit just *above* the horizon, below it the ground hides the sky.
  gradient.addColorStop(0.0, '#2e5f9e');
  gradient.addColorStop(0.3, '#5b8fc4');
  gradient.addColorStop(0.42, '#a8c4d8');
  gradient.addColorStop(0.47, '#e8d9c0');
  gradient.addColorStop(0.5, '#f4cf9a');
  gradient.addColorStop(0.53, '#b9a88c');
  gradient.addColorStop(1.0, '#8f836d');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
