# Thoroughbred — an interactive, fully procedural 3D horse

A realistic horse modeled, textured and animated **entirely in code** with
[Three.js](https://threejs.org/) (r187). No GLB models, no image files, no audio files:
the skeleton, every mesh, every texture and the neigh are generated at runtime.

The horse stands in a golden-hour paddock (sky, sun, fog, grass, fence, hills, trees),
walks, trots, canters and gallops with anatomically correct foot-fall patterns, can be
ridden with the keyboard, grazes on request and reacts to being clicked.

## Requirements

- Node.js ≥ 22.12
- A browser with WebGL2 (every current Chrome, Firefox, Safari and Edge)

## Getting started

```bash
npm install
npm run dev        # http://localhost:5173
```

```bash
npm run build      # type-check + production build into dist/
npm run preview    # serve the production build locally
```

## Controls

| Input | Action |
| --- | --- |
| Drag / scroll | Orbit and zoom (the camera follows the horse) |
| `W` / `S` or `↑` / `↓` | Speed up / slow down; the gait follows the speed |
| `A` / `D` or `←` / `→` | Steer |
| `Shift` | Gallop |
| `1` … `5` | Stand, walk, trot, canter, gallop |
| `G` | Graze (head down to the grass) |
| `C` | Reset the camera |
| Click the horse | Ear flick, head toss and a neigh |
| Panel | Gait chips, five coat colours, slow motion, sound on/off |

## How it works

```
src/horse/anatomy.ts   proportions in metres (withers height 1.62 m) and the leg layout
src/horse/gaits.ts     gait definitions: foot-fall offsets, duty factor, stride, frequency
src/horse/ik.ts        two-bone IK (shoulder→elbow→fetlock, hip→hock→fetlock)
src/horse/pose.ts      gait phase → hoof targets, body drop/pitch, solved leg poses
src/horse/skeleton.ts  procedural rig: swept superellipse torso, neck, head, legs, mane, tail
src/horse/horse.ts     state machine: speed → gait, pose cross-fade, secondary animation
src/horse/materials.ts coat presets (bay, chestnut, black, dapple grey, palomino)
src/horse/audio.ts     WebAudio synthesis of the neigh/snort
src/world/             sky dome, sun, environment map, ground, instanced grass, fence, trees
src/ui/panel.ts        HUD wiring
```

- **Gaits** follow the published foot-fall patterns (Hildebrand): walk in lateral
  sequence (RH → RF → LH → LF, always two or three hooves down), trot on diagonal
  pairs with two brief suspensions, canter on a left lead (three beats, duty factor
  0.33) and a four-beat transverse gallop (duty factor 0.22, ≈19 % of the cycle
  airborne). The stride length is `speed / frequency` and is capped at the gait's
  natural stride, so the hooves never slide: above the cruise speed the stride
  frequency rises instead.
- **Legs** are solved per frame with analytic two-bone IK against each hoof's stance/swing
  target. During the stance phase the hoof is planted in world space; during the swing
  phase it lifts on an arc and moves ahead of the body.
- **Body** motion: bob and pitch follow the gait's beat (one or two oscillations per
  stride, with a suspension phase in the gallop); the body sink is derived from the
  reach of the planted legs; the trunk rolls towards the side whose hind leg is swinging.
- **Look**: `MeshPhysicalMaterial` with sheen, bump and a light clearcoat; canvas-generated
  coat textures with dapples; ACES filmic tone mapping; a 2048² PCF shadow map that follows
  the horse; an environment map pre-filtered from the scene's own sky.

## Tests

```bash
npm run lint
npm run typecheck
npm run test
```

Vitest runs 40 tests: the pure animation logic (gaits incl. runtime foot-fall order and
suspension phases, IK, pose), smoke tests that build the complete procedural rig in Node
and check head/ear/tail posture, outward face winding, mane visibility (ray-cast), grazing,
the paddock boundary and finite transforms during a 900-frame gallop, and an environment
smoke test (scene graph, lights, instancing, shadow frustum, disposal). None of them needs
a GPU.

## Notes

- Everything is procedural; the repository contains no binary assets.
- The dev build exposes `window.__thoroughbred` (horse, camera, controls, scene, renderer)
  for inspection in the browser console.
