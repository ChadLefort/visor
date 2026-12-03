import { UNASKED_INSTANCE } from '@visor/shared/workflow/orchestration';
import type { InstanceAnswer, InstanceVerdict } from '@visor/shared/workflow/orchestration';

const verdict = (answer: InstanceAnswer, clones: boolean): InstanceVerdict => {
  if (!answer.online) return { status: "Doesn't answer", pickable: false };

  if (answer.repository === 'unknown') return UNASKED_INSTANCE;

  if (answer.repository === 'has') return { status: 'Has the repository', pickable: true };

  return clones && answer.canClone
    ? { status: 'Will clone it', pickable: true }
    : { status: "Doesn't have the repository", pickable: false };
};

export const withVerdicts = (answer: InstanceAnswer) => ({
  ...answer,
  run: verdict(answer, true),
  todo: verdict(answer, false),
});
