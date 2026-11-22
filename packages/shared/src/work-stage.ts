import type { PaletteKey } from './appearance/themes';

/**
 * Where a piece of work stands, for a Jira ticket or a pull request. A pull request keeps GitHub's
 * meanings and a lane takes the same stage where it means the same thing: waiting on a review,
 * approved, merged. On the web, `data-stage` on an element gives it the stage's color as `--stage`,
 * with `--stage-soft` and `--stage-text`.
 */
export type WorkStage =
  | 'new'
  | 'building'
  | 'review'
  | 'changes'
  | 'testing'
  | 'approved'
  | 'merged'
  | 'done'
  | 'stopped';

/** Each stage's palette colour, which the design system's `--stage-*` tokens give it on the web. */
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
