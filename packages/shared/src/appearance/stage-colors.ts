import type { WorkStage } from '../github/work-stage';
import type { PaletteKey } from './themes';

export const STAGE_COLORS = {
  new: 'dim',
  building: 'blue',
  review: 'yellow',
  changes: 'red',
  testing: 'orange',
  approved: 'green',
  merged: 'purple',
  done: 'green',
  stopped: 'red',
} as const satisfies Record<WorkStage, PaletteKey>;
