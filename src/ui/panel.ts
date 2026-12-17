/**
 * DOM wiring for the HUD: gait buttons, coat swatches, scene toggles and the
 * live readouts.
 */

import { GAITS, GAIT_ORDER, type GaitName } from '../horse/gaits';
import type { HorseSnapshot } from '../horse/horse';
import { COAT_PRESETS, type CoatPreset } from '../horse/materials';

export interface PanelHandlers {
  onGait(gait: GaitName): void;
  onGraze(): void;
  onCoat(preset: CoatPreset): void;
  onSlowMotion(value: number): void;
  onSound(enabled: boolean): void;
  onResetCamera(): void;
}

function required<T extends Element>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element: ${selector}`);
  return element;
}

export class Panel {
  private readonly gaitButtons = new Map<GaitName, HTMLButtonElement>();
  private readonly coatButtons = new Map<string, HTMLButtonElement>();
  private readonly grazeButton: HTMLButtonElement;
  private readonly gaitValue: HTMLElement;
  private readonly speedValue: HTMLElement;
  private readonly fpsValue: HTMLElement;
  readonly handlers: PanelHandlers;
  private grazeActive = false;

  constructor(handlers: PanelHandlers) {
    this.handlers = handlers;

    const gaitContainer = required<HTMLElement>('#gaits');
    for (const name of GAIT_ORDER) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'chip';
      button.textContent = GAITS[name].label;
      button.dataset.gait = name;
      button.addEventListener('click', () => {
        this.setActiveGait(name);
        handlers.onGait(name);
      });
      gaitContainer.append(button);
      this.gaitButtons.set(name, button);
    }

    this.grazeButton = document.createElement('button');
    this.grazeButton.type = 'button';
    this.grazeButton.className = 'chip chip--ghost';
    this.grazeButton.textContent = 'Graze';
    this.grazeButton.addEventListener('click', () => {
      this.grazeActive = !this.grazeActive;
      this.grazeButton.classList.toggle('is-active', this.grazeActive);
      handlers.onGraze();
    });
    gaitContainer.append(this.grazeButton);

    const coatContainer = required<HTMLElement>('#coats');
    for (const preset of COAT_PRESETS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'swatch';
      button.title = preset.label;
      button.setAttribute('aria-label', preset.label);
      button.style.setProperty('--swatch', preset.body);
      button.dataset.coat = preset.id;
      button.addEventListener('click', () => {
        this.setActiveCoat(preset.id);
        handlers.onCoat(preset);
      });
      coatContainer.append(button);
      this.coatButtons.set(preset.id, button);
    }

    this.gaitValue = required<HTMLElement>('#stat-gait');
    this.speedValue = required<HTMLElement>('#stat-speed');
    this.fpsValue = required<HTMLElement>('#stat-fps');

    const slowMotion = required<HTMLInputElement>('#slowmo');
    slowMotion.addEventListener('input', () => {
      handlers.onSlowMotion(Number(slowMotion.value));
    });

    const sound = required<HTMLInputElement>('#sound');
    sound.addEventListener('change', () => {
      handlers.onSound(sound.checked);
    });

    required<HTMLButtonElement>('#reset-camera').addEventListener('click', () => {
      handlers.onResetCamera();
    });

    this.setActiveGait('idle');
    this.setActiveCoat(COAT_PRESETS[0].id);
  }

  setActiveGait(name: GaitName): void {
    for (const [gait, button] of this.gaitButtons) {
      button.classList.toggle('is-active', gait === name);
    }
  }

  setActiveCoat(id: string): void {
    for (const [coat, button] of this.coatButtons) {
      button.classList.toggle('is-active', coat === id);
    }
  }

  setGraze(active: boolean): void {
    this.grazeActive = active;
    this.grazeButton.classList.toggle('is-active', active);
  }

  update(snapshot: HorseSnapshot, fps: number): void {
    this.gaitValue.textContent = snapshot.gaitLabel;
    this.speedValue.textContent = snapshot.speed.toFixed(1);
    this.fpsValue.textContent = Math.round(fps).toString();
    this.setActiveGait(snapshot.gait);
  }
}
