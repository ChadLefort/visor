// Why another linked instance can't take a run, in the words the split card and Start both use.
import type { RunInstances } from './orchestration';

type InstanceAnswer = Pick<
  RunInstances['instances'][number],
  'name' | 'online' | 'repository' | 'canClone'
>;

/** That an instance has no checkout of a repository and no clone folder to make one in. */
export const cantCloneWords = (name: string, repository: string) =>
  `${name} hasn't got ${repository} and can't clone it`;

/**
 * Why another instance can't take a run in `repository` now, in the words Start refuses it with;
 * nothing when it can, or can't tell.
 */
export const instanceRefusal = (answer: InstanceAnswer, repository = 'the repository') => {
  const { name } = answer;

  if (!answer.online) return `${name} didn't answer. Wait until it does, or pick another instance.`;

  if (answer.repository !== 'missing' || answer.canClone) return undefined;

  return `${cantCloneWords(name, repository)}. Add it as a project on ${name}, or set a Clone folder in ${name}'s Settings, Projects. Or pick another instance.`;
};
