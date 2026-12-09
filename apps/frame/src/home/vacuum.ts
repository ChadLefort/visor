import type { FrameEntity } from '@visor/shared/frame/frame';
import { humanize } from '@visor/shared/frame/frame-entity-text';

export type VacuumPhase = 'cleaning' | 'home' | 'docked' | 'paused' | 'idle' | 'needs';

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

export const optionLabel = (option: string) => NAMES[option] ?? humanize(option);

// Set up in the vacuum's own app, so they mean nothing picked here.
const CUSTOM = new Set(['custom', 'custom_water_flow']);

export const shownOptions = (options: readonly string[] | undefined, current?: string) =>
  options?.filter((option) => !CUSTOM.has(option) || option === current);
