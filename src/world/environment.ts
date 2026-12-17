/**
 * Paddock environment: sky dome, golden-hour sun, grass, fence, hills, trees
 * and an image-based environment map generated from the sky itself.
 */

import {
  AmbientLight,
  BackSide,
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PMREMGenerator,
  Quaternion,
  Scene,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
  Euler,
  type WebGLRenderer,
} from 'three';
import {
  createGrassTexture,
  createSkyTexture,
  createSunTexture,
  createWoodTexture,
} from './textures';

// Low evening sun (~20° elevation) for long golden-hour shadows. It sits in
// front of the horse, ~33° off the default camera axis (camera azimuth 43°, sun
// 11°), so the face is lit, the visible flank gets grazing light, the hindquarters
// fall into shadow and the cast shadow is visible on the ground behind the horse.
const SUN_DIRECTION = new Vector3(16, 5.9, 3).normalize();
const FENCE_RADIUS = 21;
const BLADE_COUNT = 5200;

export interface Environment {
  readonly sun: DirectionalLight;
  update(focus: Vector3): void;
  dispose(): void;
}

function createSkyDome(skyTexture: ReturnType<typeof createSkyTexture>): Mesh {
  const geometry = new SphereGeometry(360, 32, 20);
  const material = new MeshBasicMaterial({
    map: skyTexture,
    side: BackSide,
    fog: false,
    depthWrite: false,
  });
  const sky = new Mesh(geometry, material);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  return sky;
}

function createGround(): { mesh: Mesh; texture: ReturnType<typeof createGrassTexture> } {
  const texture = createGrassTexture(23);
  const geometry = new CircleGeometry(240, 64);
  const material = new MeshStandardMaterial({
    map: texture,
    color: new Color(0xb9c79a),
    roughness: 1,
    metalness: 0,
  });
  const mesh = new Mesh(geometry, material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return { mesh, texture };
}

function createGrassBlades(): { mesh: InstancedMesh; geometry: BufferGeometry } {
  const geometry = new BufferGeometry();
  const width = 0.035;
  const positions = new Float32Array([
    -width, 0, 0,
    width, 0, 0,
    width * 0.55, 0.62, 0.03,
    -width * 0.55, 0.62, 0.03,
    0, 1, 0.075,
  ]);
  const colours = new Float32Array([
    0.42, 0.5, 0.28,
    0.42, 0.5, 0.28,
    0.72, 0.82, 0.45,
    0.72, 0.82, 0.45,
    0.85, 0.95, 0.55,
  ]);
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 3, 2, 4]);
  geometry.computeVertexNormals();

  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
    side: DoubleSide,
  });

  const mesh = new InstancedMesh(geometry, material, BLADE_COUNT);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.frustumCulled = false;

  const matrix = new Matrix4();
  const quaternion = new Quaternion();
  const scale = new Vector3();
  const position = new Vector3();
  const tint = new Color();

  for (let i = 0; i < BLADE_COUNT; i++) {
    // Denser near the centre, thinning out towards the fence.
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.sqrt(Math.random()) * (FENCE_RADIUS - 1.2);
    position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
    quaternion.setFromEuler(new Euler(0, Math.random() * Math.PI, (Math.random() - 0.5) * 0.25));
    // Paddock grass: 15–60 cm tall, 1.5–3.5 cm wide blades.
    const size = 0.22 + Math.random() * 0.28;
    scale.set(size, size * (0.7 + Math.random() * 0.6), size);
    matrix.compose(position, quaternion, scale);
    mesh.setMatrixAt(i, matrix);
    tint.setHSL(0.24 + Math.random() * 0.05, 0.35 + Math.random() * 0.2, 0.32 + Math.random() * 0.18);
    mesh.setColorAt(i, tint);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return { mesh, geometry };
}

function createFence(): { group: Group; geometries: BufferGeometry[]; materials: MeshStandardMaterial[] } {
  const group = new Group();
  const woodTexture = createWoodTexture(31);
  const material = new MeshStandardMaterial({
    map: woodTexture,
    color: new Color(0xb59a7a),
    roughness: 0.9,
    metalness: 0,
  });

  const posts = 26;
  const postGeometry = new CylinderGeometry(0.09, 0.11, 1.45, 8);
  const railGeometry = new BoxGeometry(1, 0.11, 0.07);

  const postMesh = new InstancedMesh(postGeometry, material, posts);
  const railMesh = new InstancedMesh(railGeometry, material, posts * 3);
  postMesh.castShadow = true;
  postMesh.receiveShadow = true;
  railMesh.castShadow = true;
  railMesh.receiveShadow = true;

  const matrix = new Matrix4();
  const quaternion = new Quaternion();
  const scale = new Vector3(1, 1, 1);
  const position = new Vector3();
  const railLength = 2 * FENCE_RADIUS * Math.sin(Math.PI / posts) * 1.02;

  for (let i = 0; i < posts; i++) {
    const angle = (i / posts) * Math.PI * 2;
    const x = Math.cos(angle) * FENCE_RADIUS;
    const z = Math.sin(angle) * FENCE_RADIUS;
    position.set(x, 0.72, z);
    quaternion.setFromAxisAngle(new Vector3(0, 1, 0), -angle);
    matrix.compose(position, quaternion, scale);
    postMesh.setMatrixAt(i, matrix);

    const nextAngle = ((i + 1) / posts) * Math.PI * 2;
    const midAngle = (angle + nextAngle) / 2;
    const midX = Math.cos(midAngle) * FENCE_RADIUS;
    const midZ = Math.sin(midAngle) * FENCE_RADIUS;
    for (let level = 0; level < 3; level++) {
      position.set(midX, 0.42 + level * 0.36, midZ);
      quaternion.setFromAxisAngle(new Vector3(0, 1, 0), -midAngle + Math.PI / 2);
      scale.set(railLength, 1, 1);
      matrix.compose(position, quaternion, scale);
      railMesh.setMatrixAt(i * 3 + level, matrix);
    }
  }
  scale.set(1, 1, 1);
  postMesh.instanceMatrix.needsUpdate = true;
  railMesh.instanceMatrix.needsUpdate = true;
  group.add(postMesh, railMesh);
  return {
    group,
    geometries: [postGeometry, railGeometry],
    materials: [material],
  };
}


function createHills(): { group: Group; geometry: SphereGeometry; material: MeshStandardMaterial } {
  const group = new Group();
  const geometry = new SphereGeometry(1, 16, 10);
  const material = new MeshStandardMaterial({
    color: new Color(0x8d9b78),
    roughness: 1,
    metalness: 0,
    fog: true,
  });
  for (let i = 0; i < 18; i++) {
    const angle = (i / 18) * Math.PI * 2 + 0.2;
    const radius = 165 + (i % 3) * 18;
    const hill = new Mesh(geometry, material);
    hill.position.set(Math.cos(angle) * radius, -6, Math.sin(angle) * radius);
    hill.scale.set(45 + (i % 4) * 12, 14 + (i % 5) * 4, 45);
    group.add(hill);
  }
  return { group, geometry, material };
}

function createTrees(): { group: Group; geometries: BufferGeometry[]; materials: MeshStandardMaterial[] } {
  const group = new Group();
  const trunkGeometry = new CylinderGeometry(0.18, 0.28, 3.2, 7);
  const leafGeometry = new SphereGeometry(1, 10, 8);
  const trunkMaterial = new MeshStandardMaterial({ color: new Color(0x5a4128), roughness: 0.95 });
  const leafMaterial = new MeshStandardMaterial({ color: new Color(0x4d6b34), roughness: 0.95 });

  const spots = [
    [-34, -18], [30, -26], [38, 14], [-42, 22], [12, 42], [-16, -44],
  ];
  for (const [x, z] of spots) {
    const tree = new Group();
    const trunk = new Mesh(trunkGeometry, trunkMaterial);
    trunk.position.y = 1.6;
    trunk.castShadow = true;
    tree.add(trunk);
    for (let i = 0; i < 3; i++) {
      const leaves = new Mesh(leafGeometry, leafMaterial);
      leaves.position.set((i - 1) * 0.8, 3.4 + i * 0.7, (i % 2) * 0.6);
      leaves.scale.setScalar(1.5 - i * 0.25);
      leaves.castShadow = true;
      tree.add(leaves);
    }
    tree.position.set(x, 0, z);
    group.add(tree);
  }
  return { group, geometries: [trunkGeometry, leafGeometry], materials: [trunkMaterial, leafMaterial] };
}

function createEnvironmentMap(
  renderer: WebGLRenderer,
  skyTexture: ReturnType<typeof createSkyTexture>,
): ReturnType<PMREMGenerator['fromScene']> {
  const scene = new Scene();
  const sky = createSkyDome(skyTexture);
  scene.add(sky);
  const ground = new Mesh(
    new CircleGeometry(400, 24),
    new MeshBasicMaterial({ color: new Color(0x7d8f5c) }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.5;
  scene.add(ground);

  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0.04, 0.1, 500);
  pmrem.dispose();
  sky.geometry.dispose();
  (sky.material as MeshBasicMaterial).dispose();
  ground.geometry.dispose();
  (ground.material as MeshBasicMaterial).dispose();
  return target;
}

export function createEnvironment(scene: Scene, renderer: WebGLRenderer): Environment {
  const disposables: { dispose(): void }[] = [];
  const skyTexture = createSkyTexture();
  disposables.push(skyTexture);
  const sky = createSkyDome(skyTexture);
  scene.add(sky);
  disposables.push(sky.geometry, sky.material as MeshBasicMaterial);

  scene.fog = new Fog(0xd9dcc9, 40, 190);

  const sunTexture = createSunTexture();
  const sunSprite = new Sprite(
    new SpriteMaterial({
      map: sunTexture,
      color: 0xfff2d4,
      transparent: true,
      depthWrite: false,
      fog: false,
    }),
  );
  sunSprite.position.copy(SUN_DIRECTION).multiplyScalar(330);
  sunSprite.scale.setScalar(150);
  scene.add(sunSprite);
  disposables.push(sunTexture, sunSprite.material);

  const { mesh: ground, texture: groundTexture } = createGround();
  scene.add(ground);
  disposables.push(ground.geometry, ground.material as MeshStandardMaterial, groundTexture);

  const { mesh: blades, geometry: bladeGeometry } = createGrassBlades();
  scene.add(blades);
  disposables.push(bladeGeometry, blades.material as MeshStandardMaterial);

  const fence = createFence();
  scene.add(fence.group);
  disposables.push(...fence.geometries, ...fence.materials);

  const hills = createHills();
  scene.add(hills.group);
  disposables.push(hills.geometry, hills.material);

  const trees = createTrees();
  scene.add(trees.group);
  disposables.push(...trees.geometries, ...trees.materials);

  const sun = new DirectionalLight(0xffd2a0, 3.4);
  sun.position.copy(SUN_DIRECTION).multiplyScalar(28);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -8;
  sun.shadow.camera.right = 8;
  sun.shadow.camera.top = 8;
  sun.shadow.camera.bottom = -8;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 70;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.025;
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.radius = 2.5;
  scene.add(sun);
  scene.add(sun.target);

  const hemisphere = new HemisphereLight(0xbdd4f2, 0x6f7d4d, 0.85);
  scene.add(hemisphere);
  const ambient = new AmbientLight(0xffe9d0, 0.16);
  scene.add(ambient);

  const environmentMap = createEnvironmentMap(renderer, skyTexture);
  scene.environment = environmentMap.texture;

  return {
    sun,
    update(focus: Vector3) {
      sun.position.copy(focus).addScaledVector(SUN_DIRECTION, 28);
      sun.target.position.copy(focus);
      sun.target.updateMatrixWorld();
    },
    dispose() {
      for (const disposable of disposables) disposable.dispose();
      environmentMap.dispose();
      sun.shadow.map?.dispose();
    },
  };
}
