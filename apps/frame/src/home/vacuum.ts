import type { FrameEntity } from '@visor/shared/frame';

import { humanize } from './climate';

/** What a vacuum is doing, as the frame draws it: its robot, its status and its buttons. */
export type VacuumPhase = 'cleaning' | 'home' | 'docked' | 'paused' | 'idle' | 'needs';

/** Home Assistant's vacuum states as phases; anything else is idle. */
export const vacuumPhase = (state: string): VacuumPhase => {
  switch (state) {
    case 'cleaning':
      return 'cleaning';
    case 'returning':
      return 'home';
    case 'docked':
      return 'docked';
    case 'paused':
      return 'paused';
    case 'error':
      return 'needs';
    default:
      return 'idle';
  }
};

const PHASES: Record<VacuumPhase, string> = {
  cleaning: 'Cleaning',
  home: 'Heading home',
  docked: 'Docked',
  paused: 'Paused',
  idle: 'Idle',
  needs: 'Needs you',
};

/** "Docked, 87%", "Cleaning, 64%" or "Needs you"; just "Docked" without `battery`, for a narrow card. */
export const vacuumStatus = (entity: FrameEntity, state = entity.state, battery = true) => {
  if (state === 'unavailable') return 'Unavailable';

  const phase = vacuumPhase(state);

  return !battery || entity.battery === undefined || phase === 'needs'
    ? PHASES[phase]
    : `${PHASES[phase]}, ${entity.battery}%`;
};

const NAMES: Record<string, string> = {
  vac_and_mop: 'Vacuum and mop',
  max_plus: 'Max+',
  deep_plus: 'Deep+',
  smart_mode: 'Smart',
};

/** An option as the frame names it: "vac_and_mop" is "Vacuum and mop", "max_plus" is "Max+". */
export const optionLabel = (option: string) => NAMES[option] ?? humanize(option);

// Set up in the vacuum's own app, so they mean nothing picked here.
const CUSTOM = new Set(['custom', 'custom_water_flow']);

/** The options worth a button: a custom one only while it's in use. */
export const shownOptions = (options: readonly string[] | undefined, current?: string) =>
  options?.filter((option) => !CUSTOM.has(option) || option === current);
