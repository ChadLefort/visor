import type { RunInstances } from '@visor/shared/workflow/orchestration';

type InstanceAnswer = Pick<
  RunInstances['instances'][number],
  'name' | 'online' | 'repository' | 'canClone'
>;

export const cantCloneWords = (name: string, repository: string) =>
  `${name} hasn't got ${repository} and can't clone it`;

export const instanceRefusal = (answer: InstanceAnswer, repository = 'the repository') => {
  const { name } = answer;

  if (!answer.online) return `${name} didn't answer. Wait until it does, or pick another instance.`;

  if (answer.repository !== 'missing' || answer.canClone) return undefined;

  return `${cantCloneWords(name, repository)}. Add it as a project on ${name}, or set a Clone directory in ${name}'s Settings, Projects. Or pick another instance.`;
};
