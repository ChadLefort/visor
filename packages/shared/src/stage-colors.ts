import type { PaletteKey } from './appearance/themes';
import type { WorkStage } from './work-stage';

/**
 * Each work stage's palette colour, shared by Jira's lanes and pull requests, which the design
 * system's `--stage-*` tokens give it on the web.
 */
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
