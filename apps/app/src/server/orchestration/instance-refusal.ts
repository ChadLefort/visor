import { vmAt } from '@visor/shared/link/vm-address';
import type { RunInstances } from '@visor/shared/workflow/orchestration';

import { unrecognizedBy } from '~/server/link/peer-call';

type InstanceAnswer = Pick<
  RunInstances['instances'][number],
  'url' | 'name' | 'online' | 'repository' | 'canClone'
> & { unrecognized?: true };

export const cantCloneWords = (name: string, repository: string) =>
  `${name} hasn't got ${repository} and can't clone it`;

export const vmHoldsAnother = (name: string, repository = 'the repository') =>
  `${name} doesn't have ${repository}. A VM holds one project, so pick another instance.`;

export const instanceRefusal = (answer: InstanceAnswer, repository = 'the repository') => {
  const { name } = answer;

  if (answer.unrecognized) return `${unrecognizedBy(name)} Or pick another instance.`;

  if (!answer.online) return `${name} didn't answer. Wait until it does, or pick another instance.`;

  if (answer.repository !== 'missing' || answer.canClone) return undefined;

  if (vmAt(answer.url)) return vmHoldsAnother(name, repository);

  return `${cantCloneWords(name, repository)}. Add it as a project on ${name}, or set a Clone directory in ${name}'s Settings, Projects. Or pick another instance.`;
};
