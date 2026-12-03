import { LinkedRepositoryReplySchema } from '@visor/shared/link/linked-runs';
import { WorkflowControlError } from '@visor/shared/responses';
import type { InstanceAnswer, RunInstances } from '@visor/shared/workflow/orchestration';

import { repositoryIdentity } from '~/server/chats/repository-identity';
import type { LinkService } from '~/server/link/service';

import { withVerdicts } from './instance-verdicts';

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
    const refused = error instanceof WorkflowControlError && error.code === 'invalid-request';

    return { ...base, online: refused, repository: 'unknown' };
  }
};

export const createRunInstances = (link: () => LinkService, projects: () => Promise<string[]>) => {
  const answers = new Map<string, { at: number; value: Promise<InstanceAnswer[]> }>();

  const answer = async (project: string): Promise<RunInstances> => {
    if (!(await projects()).includes(project)) {
      throw new WorkflowControlError('invalid-request', `${project} isn't one of your projects.`);
    }

    const view = link().view();
    const members = view.linked ? view.members.filter((member) => member.url !== view.self) : [];
    const repository = await repositoryIdentity(project);

    if (!repository) {
      return {
        instances: members.map(({ url, name }) =>
          withVerdicts({ url, name, online: true, repository: 'unknown', canClone: false }),
        ),
      };
    }

    const kept = answers.get(repository);

    if (kept && Date.now() - kept.at < ANSWER_MS) {
      return { repository, instances: (await kept.value).map(withVerdicts) };
    }

    const ask: AskRepository = (url, asked) => link().askRepository(url, { repository: asked });
    const value = Promise.all(members.map((member) => askInstance(ask, member, repository)));

    answers.set(repository, { at: Date.now(), value });

    return { repository, instances: (await value).map(withVerdicts) };
  };

  // Start asks the instances afresh, so what's kept for its repositories is older than it knows.
  return { answer, forget: (repository: string) => answers.delete(repository) };
};
