/**
 * Coat presets and the materials used by the horse.
 */

import {
  Color,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  type CanvasTexture,
  type Material,
} from 'three';
import { createBumpTexture, createCoatTexture, createHairTexture } from '../world/textures';

export interface CoatPreset {
  readonly id: string;
  readonly label: string;
  readonly body: string;
  readonly points: string;
  readonly mane: string;
  readonly tail: string;
  readonly hoof: string;
  readonly muzzle: string;
  readonly eye: string;
  readonly dapple: boolean;
}

export const COAT_PRESETS: readonly CoatPreset[] = [
  {
    id: 'bay',
    label: 'Bay',
    body: '#7b4a2a',
    points: '#231a15',
    mane: '#1a1411',
    tail: '#1a1411',
    hoof: '#2b2724',
    muzzle: '#2f241d',
    eye: '#120d0a',
    dapple: false,
  },
  {
    id: 'chestnut',
    label: 'Chestnut',
    body: '#8c4d27',
    points: '#6d3a1c',
    mane: '#6d3d1f',
    tail: '#6d3d1f',
    hoof: '#33291f',
    muzzle: '#3a2a1c',
    eye: '#1a1109',
    dapple: false,
  },
  {
    id: 'black',
    label: 'Black',
    body: '#242120',
    points: '#151312',
    mane: '#100e0d',
    tail: '#100e0d',
    hoof: '#2e2a28',
    muzzle: '#1c1918',
    eye: '#0b0a09',
    dapple: false,
  },
  {
    id: 'grey',
    label: 'Dapple Grey',
    body: '#a3a29e',
    points: '#8f8e8a',
    mane: '#77766f',
    tail: '#77766f',
    hoof: '#3a3733',
    muzzle: '#6d6b66',
    eye: '#141210',
    dapple: true,
  },
  {
    id: 'palomino',
    label: 'Palomino',
    body: '#c79a52',
    points: '#a97f3f',
    mane: '#efe2c2',
    tail: '#efe2c2',
    hoof: '#3b332a',
    muzzle: '#4a3a25',
    eye: '#1b130a',
    dapple: false,
  },
];

export interface CoatMaterials {
  readonly body: MeshPhysicalMaterial;
  readonly points: MeshPhysicalMaterial;
  readonly mane: MeshStandardMaterial;
  readonly tail: MeshStandardMaterial;
  readonly hoof: MeshStandardMaterial;
  readonly muzzle: MeshStandardMaterial;
  readonly eye: MeshPhysicalMaterial;
  readonly earInner: MeshStandardMaterial;
  readonly all: Material[];
  apply(preset: CoatPreset): void;
  dispose(): void;
}

function physicalCoat(
  map: CanvasTexture,
  bumpMap: CanvasTexture,
  color: string,
): MeshPhysicalMaterial {
  return new MeshPhysicalMaterial({
    map,
    bumpMap,
    bumpScale: 0.0022,
    color: new Color(color),
    roughness: 0.78,
    metalness: 0,
    sheen: 0.55,
    sheenRoughness: 0.65,
    sheenColor: new Color(color).multiplyScalar(1.35),
    clearcoat: 0.08,
    clearcoatRoughness: 0.7,
    envMapIntensity: 0.6,
  });
}

function hairMaterial(map: CanvasTexture, color: string): MeshStandardMaterial {
  return new MeshStandardMaterial({
    map,
    color: new Color(color),
    roughness: 0.92,
    metalness: 0,
    alphaTest: 0.28,
    side: 2, // DoubleSide
    envMapIntensity: 0.35,
  });
}

/**
 * Hair streaks are painted along canvas Y. The tail hair is a swept tube whose
 * v coordinate wraps *around* the ring, so rotate the texture to run along u.
 * (The mane ribbons use v = root → tip and need no rotation.)
 */
function tailHairTexture(color: string): CanvasTexture {
  const texture = createHairTexture(color, 17);
  texture.center.set(0.5, 0.5);
  texture.rotation = Math.PI / 2;
  return texture;
}

export function createCoatMaterials(initial: CoatPreset): CoatMaterials {
  const coatMap = createCoatTexture({ base: initial.body, dapple: initial.dapple, seed: 7 });
  const bumpMap = createBumpTexture(11);
  const maneMap = createHairTexture(initial.mane, 13);
  const tailMap = tailHairTexture(initial.tail);

  const body = physicalCoat(coatMap, bumpMap, '#ffffff');
  const points = physicalCoat(coatMap, bumpMap, initial.points);
  const mane = hairMaterial(maneMap, '#ffffff');
  const tail = hairMaterial(tailMap, '#ffffff');
  const hoof = new MeshStandardMaterial({
    color: new Color(initial.hoof),
    roughness: 0.45,
    metalness: 0.05,
    envMapIntensity: 0.5,
  });
  const muzzle = new MeshStandardMaterial({
    color: new Color(initial.muzzle),
    roughness: 0.7,
    metalness: 0,
  });
  const eye = new MeshPhysicalMaterial({
    color: new Color(initial.eye),
    roughness: 0.08,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.4,
  });
  const earInner = new MeshStandardMaterial({
    color: new Color(initial.muzzle).multiplyScalar(0.7),
    roughness: 0.95,
    metalness: 0,
    side: 2,
  });

  const materials: CoatMaterials = {
    body,
    points,
    mane,
    tail,
    hoof,
    muzzle,
    eye,
    earInner,
    all: [body, points, mane, tail, hoof, muzzle, eye, earInner],
    apply(preset) {
      // Free the GPU textures of the previous coat (points.map aliases body.map).
      const nextCoat = createCoatTexture({ base: preset.body, dapple: preset.dapple, seed: 7 });
      body.map?.dispose();
      body.map = nextCoat;
      body.needsUpdate = true;
      points.map = body.map;
      points.color.set(preset.points);
      points.needsUpdate = true;
      const nextMane = createHairTexture(preset.mane, 13);
      mane.map?.dispose();
      mane.map = nextMane;
      mane.needsUpdate = true;
      const nextTail = tailHairTexture(preset.tail);
      tail.map?.dispose();
      tail.map = nextTail;
      tail.needsUpdate = true;
      hoof.color.set(preset.hoof);
      muzzle.color.set(preset.muzzle);
      eye.color.set(preset.eye);
      earInner.color.set(preset.muzzle).multiplyScalar(0.7);
    },
    dispose() {
      for (const material of materials.all) {
        material.dispose();
      }
      body.map?.dispose();
      mane.map?.dispose();
      tail.map?.dispose();
      bumpMap.dispose();
    },
  };

  return materials;
}
