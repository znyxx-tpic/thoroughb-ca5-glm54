import './style.css';
import { Raycaster, Scene, Vector2, Vector3, PerspectiveCamera } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { startLoop } from './core/loop';
import { createRenderer, isWebGL2Available } from './core/renderer';
import { HorseAudio } from './horse/audio';
import { GAITS, type GaitName } from './horse/gaits';
import { Horse } from './horse/horse';
import { COAT_PRESETS, type CoatPreset } from './horse/materials';
import { Panel } from './ui/panel';
import { createEnvironment } from './world/environment';

// Front three-quarter view: shows the head, neck and mane on load.
const CAMERA_OFFSET = new Vector3(4.9, 2.4, 4.6);

function showError(message: string): void {
  const error = document.querySelector<HTMLElement>('#error');
  if (!error) return;
  error.hidden = false;
  error.textContent = message;
}

function bootstrap(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#scene');
  if (!canvas) throw new Error('Missing #scene canvas');

  if (!isWebGL2Available()) {
    showError(
      'WebGL2 is not available in this browser. The 3D horse needs WebGL2 — please enable hardware acceleration or use a current browser.',
    );
    return;
  }

  const renderer = createRenderer(canvas);
  const scene = new Scene();
  const camera = new PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 600);
  camera.position.copy(CAMERA_OFFSET);

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 1.15, 0);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.minDistance = 2.2;
  controls.maxDistance = 32;
  controls.maxPolarAngle = Math.PI / 2 - 0.02;
  controls.enablePan = false;
  controls.update();

  const environment = createEnvironment(scene, renderer);
  const horse = new Horse(COAT_PRESETS[0]);
  scene.add(horse.group);

  const audio = new HorseAudio();

  let baseSpeed = 0;
  let graze = false;
  let slowMotion = 1;
  const keys = new Set<string>();

  const panel = new Panel({
    onGait(gait: GaitName) {
      graze = false;
      panel.setGraze(false);
      baseSpeed = gait === 'idle' ? 0 : GAITS[gait].frequency * (GAITS[gait].stanceTravel / GAITS[gait].duty);
    },
    onGraze() {
      graze = !graze;
      panel.setGraze(graze);
      if (graze) {
        baseSpeed = 0;
        audio.snort();
      }
    },
    onCoat(preset: CoatPreset) {
      horse.setCoat(preset);
    },
    onSlowMotion(value: number) {
      slowMotion = value;
    },
    onSound(enabled: boolean) {
      audio.setEnabled(enabled);
    },
    onResetCamera() {
      const offset = CAMERA_OFFSET.clone().applyAxisAngle(new Vector3(0, 1, 0), horse.group.rotation.y);
      camera.position.copy(horse.position).add(offset);
      controls.target.copy(horse.position).add(new Vector3(0, 1.15, 0));
      controls.update();
    },
  });

  const raycaster = new Raycaster();
  const pointer = new Vector2();
  let pointerDown: { x: number; y: number; time: number } | null = null;

  const onPointerDown = (event: PointerEvent): void => {
    pointerDown = { x: event.clientX, y: event.clientY, time: performance.now() };
    void audio.unlock();
  };

  const onPointerUp = (event: PointerEvent): void => {
    if (!pointerDown || event.button !== 0) return;
    const moved = Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y);
    const elapsed = performance.now() - pointerDown.time;
    pointerDown = null;
    if (moved > 6 || elapsed > 500) return;
    const rect = canvas.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(horse.rig.pickables, false);
    if (hits.length > 0) {
      horse.react();
      audio.neigh();
    }
  };
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointerup', onPointerUp);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.target instanceof HTMLInputElement) return;
    keys.add(event.code);
    void audio.unlock();
    const digitGaits: Record<string, GaitName> = {
      Digit1: 'idle',
      Digit2: 'walk',
      Digit3: 'trot',
      Digit4: 'canter',
      Digit5: 'gallop',
    };
    if (digitGaits[event.code]) {
      const gait = digitGaits[event.code];
      panel.setActiveGait(gait);
      graze = false;
      panel.setGraze(false);
      baseSpeed = gait === 'idle' ? 0 : GAITS[gait].frequency * (GAITS[gait].stanceTravel / GAITS[gait].duty);
    }
    if (event.code === 'KeyG') panel.handlers.onGraze();
    if (event.code === 'KeyC') panel.handlers.onResetCamera();
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    keys.delete(event.code);
  };

  const onBlur = (): void => keys.clear();

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  let fps = 60;
  let fpsFrames = 0;
  let fpsTime = 0;

  const followTarget = new Vector3(0, 1.15, 0);

  const loop = startLoop((rawDt) => {
    const dt = rawDt * slowMotion;

    if (keys.has('KeyW') || keys.has('ArrowUp')) baseSpeed = Math.min(11, baseSpeed + 2.4 * rawDt);
    if (keys.has('KeyS') || keys.has('ArrowDown')) baseSpeed = Math.max(0, baseSpeed - 3 * rawDt);
    if (keys.has('ShiftLeft') || keys.has('ShiftRight')) baseSpeed = Math.max(baseSpeed, 9.6);
    const turn =
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
      (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);

    const snapshot = horse.update(dt, {
      targetSpeed: graze ? 0 : baseSpeed,
      turn,
      graze,
    });

    // Follow the horse while keeping the orbit offset intact.
    const nextTarget = followTarget.copy(snapshot.position).add(new Vector3(0, 1.15, 0));
    const delta = nextTarget.clone().sub(controls.target);
    camera.position.add(delta);
    controls.target.copy(nextTarget);
    controls.update();

    environment.update(snapshot.position);
    renderer.render(scene, camera);

    fpsFrames += 1;
    fpsTime += rawDt;
    if (fpsTime >= 0.5) {
      fps = fpsFrames / fpsTime;
      fpsFrames = 0;
      fpsTime = 0;
      panel.update(snapshot, fps);
    }
  });

  const onResize = (): void => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight, false);
  };
  window.addEventListener('resize', onResize);

  const hint = document.querySelector<HTMLElement>('#hint');
  if (hint) {
    window.setTimeout(() => hint.classList.add('is-faded'), 6000);
  }

  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__thoroughbred = {
      horse,
      camera,
      controls,
      scene,
      renderer,
      setBaseSpeed: (value: number) => {
        baseSpeed = value;
      },
    };
  }

  import.meta.hot?.dispose(() => {
    loop.stop();
    window.removeEventListener('resize', onResize);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointerup', onPointerUp);
    controls.dispose();
    renderer.dispose();
    horse.dispose();
    environment.dispose();
    audio.dispose();
  });
}

bootstrap();
