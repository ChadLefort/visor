import type { CouncilSlot } from '@visor/shared/agents/council';
import type { CouncilFile, CouncilLook } from '@visor/shared/agents/council-files';
import { MODE_LABELS } from '@visor/shared/agents/council-progress';
import { DEFINITION_WORDS } from '@visor/shared/agents/definition-words';
import { modelReference } from '@visor/shared/models/model-options';

const count = (slots: readonly CouncilSlot[], noun: string) => {
  const total = slots.reduce((sum, slot) => sum + slot.count, 0);

  return `${total} ${noun}${total === 1 ? '' : 's'}`;
};

const models = ({ lineup }: CouncilLook) => [
  ...new Set(
    [...lineup.workers, ...lineup.reviewers, ...(lineup.apply ? [lineup.apply] : [])].flatMap(
      ({ model }) => (model ? [modelReference(model.provider, model.modelId)] : []),
    ),
  ),
];

export const councilSummary = (scope: CouncilFile['scope'], look: CouncilLook | undefined) =>
  [
    DEFINITION_WORDS.council.scopes[scope],
    ...(look
      ? [
          count(look.lineup.workers, 'worker'),
          count(look.lineup.reviewers, 'reviewer'),
          MODE_LABELS[look.lineup.mode],
          ...models(look),
        ]
      : []),
  ].join(' · ');
