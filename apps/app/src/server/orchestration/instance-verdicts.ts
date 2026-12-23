import { vmAt } from '@visor/shared/link/vm-address';
import { UNASKED_INSTANCE } from '@visor/shared/workflow/orchestration';
import type {
  InstanceAnswer,
  InstanceStart,
  InstanceVerdict,
} from '@visor/shared/workflow/orchestration';

import { instanceRefusal } from './instance-refusal';

const verdict = (answer: InstanceAnswer, clones: boolean): InstanceVerdict => {
  if (!answer.online) return { status: "Doesn't answer", pickable: false };

  if (answer.repository === 'unknown') return UNASKED_INSTANCE;

  if (answer.repository === 'has') {
    return {
      status: vmAt(answer.url) ? 'Has the repository, Claude Code only' : 'Has the repository',
      pickable: true,
    };
  }

  return clones && answer.canClone
    ? { status: 'Will clone it', pickable: true }
    : { status: "Doesn't have the repository", pickable: false };
};

const startOf = (answer: InstanceAnswer, repository?: string): InstanceStart | undefined => {
  const refused = instanceRefusal(answer, repository);

  if (refused) return { state: 'blocked', text: refused };

  if (answer.repository !== 'missing') return undefined;

  return {
    state: 'clones',
    text: `${answer.name} clones ${repository ?? 'the repository'} first, then starts the run.`,
  };
};

export const withVerdicts = (answer: InstanceAnswer, repository?: string) => ({
  ...answer,
  run: verdict(answer, true),
  todo: vmAt(answer.url)
    ? { status: "Doesn't take todos", pickable: false }
    : verdict(answer, false),
  start: startOf(answer, repository),
});
