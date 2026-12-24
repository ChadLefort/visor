import { mentionInstances } from '@visor/shared/composer/mentions';
import type { LinkView } from '@visor/shared/link/link';
import { OWN_MACHINE } from '@visor/shared/link/vm-address';
import { RequestError } from '@visor/shared/responses';
import { NEW_VM } from '@visor/shared/vms/vm-protocol';
import { NO_ORIGIN } from '@visor/shared/workflow/orchestration';
import type { InstanceAnswer, RunInstances } from '@visor/shared/workflow/orchestration';

import { repositoryIdentity } from '~/server/git/repository-identity';

import { withVerdicts } from './instance-verdicts';
import { LinkedRepositoryReplySchema } from './linked-runs';

const ANSWER_MS = 10_000;

type Member = { url: string; name: string };

type AskRepository = (url: string, repository: string) => Promise<unknown>;

/**
 * One instance's answer: offline when it doesn't answer, unknown when it turns the question away,
 * as one from before runs does.
 */
export const askInstance = async (
  ask: AskRepository,
  member: Member,
  repository: string,
): Promise<InstanceAnswer> => {
  const base = { url: member.url, name: member.name, canClone: false };

  try {
    const reply = LinkedRepositoryReplySchema.safeParse(await ask(member.url, repository));

    if (!reply.success) return { ...base, online: true, repository: 'unknown' };

    return {
      ...base,
      online: true,
      repository: reply.data.has ? 'has' : 'missing',
      canClone: reply.data.canClone,
    };
  } catch (error) {
    const refused = error instanceof RequestError && error.code === 'invalid-request';

    return { ...base, online: refused, repository: 'unknown' };
  }
};

export const createRunInstances = (
  view: () => LinkView,
  ask: AskRepository,
  projects: () => Promise<string[]>,
) => {
  const answers = new Map<string, { at: number; value: Promise<InstanceAnswer> }>();

  const others = () => mentionInstances(view());

  const answerable = () => {
    const { forVms } = view();
    const own = forVms?.[NEW_VM]?.filter(({ url }) => url === OWN_MACHINE) ?? [];

    return [...own, ...others()];
  };

  const answerOf = (repository: string, member: Member) => {
    const key = `${repository} ${member.url}`;
    const kept = answers.get(key);

    if (kept && Date.now() - kept.at < ANSWER_MS) return kept.value;

    const value = askInstance(ask, member, repository);

    answers.set(key, { at: Date.now(), value });

    return value;
  };

  const forRepository = (repository: string, asked: (url: string) => boolean = () => true) =>
    Promise.all(
      others()
        .filter((member) => asked(member.url))
        .map((member) => answerOf(repository, member)),
    );

  const answer = async (project: string): Promise<RunInstances> => {
    if (!(await projects()).includes(project)) {
      throw new RequestError('invalid-request', `${project} isn't one of your projects.`);
    }

    const members = answerable();
    const repository = await repositoryIdentity(project);

    if (!repository) {
      return {
        instances: members.map(({ url, name }) => ({
          ...withVerdicts({ url, name, online: true, repository: 'unknown', canClone: false }),
          run: NO_ORIGIN,
        })),
      };
    }

    const answered = await Promise.all(members.map((member) => answerOf(repository, member)));

    return { repository, instances: answered.map((item) => withVerdicts(item, repository)) };
  };

  // Start asks the instances afresh, so what's kept for its repositories is older than it knows.
  const forget = (repository: string) => {
    for (const key of answers.keys()) {
      if (key.startsWith(`${repository} `)) answers.delete(key);
    }
  };

  return { answer, forRepository, forget };
};
