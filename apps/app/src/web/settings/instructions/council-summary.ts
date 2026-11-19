import type { CouncilSlot } from '@visor/shared/council';
import type { CouncilFile, CouncilLook } from '@visor/shared/council-files';
import { modelReference } from '@visor/shared/types';

import { MODE_LABELS } from '@/web/council/council-run';

const count = (slots: readonly CouncilSlot[], noun: string) => {
  const total = slots.reduce((sum, slot) => sum + slot.count, 0);

  return `${total} ${noun}${total === 1 ? '' : 's'}`;
};

// Each model the lineup names once, in the order it first comes.
const models = ({ lineup }: CouncilLook) => [
  ...new Set(
    [...lineup.workers, ...lineup.reviewers, ...(lineup.apply ? [lineup.apply] : [])].flatMap(
      ({ model }) => (model ? [modelReference(model.provider, model.modelId)] : []),
    ),
  ),
];

/**
 * What Visor reads from a council's text, for its editor's heading: how many workers and reviewers
 * run, copies counted, whether it makes changes, and the models it names.
 */
export const councilSummary = (scope: CouncilFile['scope'], look: CouncilLook | undefined) =>
  [
    scope === 'project' ? 'Project council' : 'Council for all projects',
    ...(look
      ? [
          count(look.lineup.workers, 'worker'),
          count(look.lineup.reviewers, 'reviewer'),
          MODE_LABELS[look.lineup.mode],
          ...models(look),
        ]
      : []),
  ].join(' · ');
