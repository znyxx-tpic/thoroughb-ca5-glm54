import { describe, expect, it, vi } from 'vitest';
import {
  AmbientLight,
  DirectionalLight,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Scene,
  Vector3,
  Fog,
  type WebGLRenderer,
} from 'three';
import { installCanvasMock } from './support/canvasMock';

// PMREMGenerator needs a GL context; the env map itself is irrelevant here.
vi.mock('three', async (importOriginal) => {
  const actual = (await importOriginal()) as object;
  return {
    ...actual,
    PMREMGenerator: class {
      fromScene() {
        return { texture: null, dispose() {} };
      }
      dispose() {}
    },
  };
});

installCanvasMock();

describe('Paddock environment smoke test', () => {
  it('builds the full scene graph without a GL context', async () => {
    const { createEnvironment } = await import('../world/environment');
    const scene = new Scene();
    const environment = createEnvironment(scene, {} as WebGLRenderer);

    const types = scene.children.map((child) => child.type);
    expect(types).toContain('DirectionalLight');
    expect(scene.children.some((child) => child instanceof AmbientLight)).toBe(true);
    expect(scene.children.some((child) => child instanceof HemisphereLight)).toBe(true);
    expect(types).toContain('Sprite');
    expect(types).toContain('Group');
    expect(scene.fog).toBeInstanceOf(Fog);

    const sun = scene.children.find((child): child is DirectionalLight => child instanceof DirectionalLight);
    expect(sun).toBeDefined();
    const light = sun!;
    expect(light).toBe(environment.sun);
    expect(light.castShadow).toBe(true);
    expect(light.shadow.mapSize.x).toBeGreaterThanOrEqual(1024);

    const instanced: InstancedMesh[] = [];
    scene.traverse((child) => {
      if (child instanceof InstancedMesh) instanced.push(child);
    });
    expect(instanced.length).toBeGreaterThanOrEqual(3); // grass blades, posts, rails
    const blades = instanced.find((mesh) => mesh.count > 1000);
    expect(blades?.count).toBe(5200);
    // Every blade carries a random heading (regression: rotations were silently dropped).
    const matrix = new Matrix4();
    const rotated = [0, 1, 2, 3, 4].some((index) => {
      blades!.getMatrixAt(index, matrix);
      return Math.abs(matrix.elements[2]) > 1e-3;
    });
    expect(rotated).toBe(true);

    const focus = new Vector3(5, 0, -3);
    environment.update(focus);
    expect(light.position.distanceTo(focus)).toBeCloseTo(28, 5);
    expect(light.target.position.equals(focus)).toBe(true);

    // The fence ring is a closed circle of posts and three rails per post.
    const posts = instanced.find((mesh) => mesh.count > 10 && mesh.count < 100);
    const rails = instanced.find((mesh) => mesh.count === (posts?.count ?? 0) * 3);
    expect(posts).toBeDefined();
    expect(rails).toBeDefined();

    expect(() => environment.dispose()).not.toThrow();
  });
});
