import { LinkedRepositoryReplySchema } from '@visor/shared/linked-runs';
import type { RunInstances } from '@visor/shared/orchestration';
import { WorkflowControlError } from '@visor/shared/responses';

import { repositoryIdentity } from '@/server/chats/repository-identity';
import type { LinkService } from '@/server/link/service';

import type { Peer, Peers } from './remote-runs';

/** How long an answer about which instances can take a run stays good. */
const ANSWER_MS = 10_000;

type RunInstance = RunInstances['instances'][number];

// One instance's answer: offline when it doesn't answer, unknown when it turns the question away,
// as one from before runs does.
const askOne = async (peers: Peers, member: Peer, repository: string) => {
  const base = { url: member.url, name: member.name, canClone: false };

  try {
    const reply = LinkedRepositoryReplySchema.safeParse(
      await peers.repository(member.url, repository),
    );

    if (!reply.success) return { ...base, online: true, repository: 'unknown' as const };

    return {
      ...base,
      online: true,
      repository: reply.data.has ? ('has' as const) : ('missing' as const),
      canClone: reply.data.canClone,
    };
  } catch (error) {
    const refused = error instanceof WorkflowControlError && error.code === 'invalid-request';

    return { ...base, online: refused, repository: 'unknown' as const };
  }
};

/**
 * Which of the other linked instances could take a run in one of the owner's projects: each is
 * asked at once, briefly, and the answers are kept a little while. A project with no origin remote
 * can't be found elsewhere, so every instance answers unknown for it.
 */
export const createRunInstances = (
  link: () => LinkService,
  peers: Peers,
  projects: () => Promise<string[]>,
) => {
  const answers = new Map<string, { at: number; value: Promise<RunInstance[]> }>();

  return async (project: string): Promise<RunInstances> => {
    if (!(await projects()).includes(project))
      throw new WorkflowControlError('invalid-request', `${project} isn't one of your projects.`);

    const view = link().view();
    const members = view.linked ? view.members.filter((member) => member.url !== view.self) : [];
    const repository = await repositoryIdentity(project);

    if (!repository)
      return {
        instances: members.map(({ url, name }) => ({
          url,
          name,
          online: true,
          repository: 'unknown' as const,
          canClone: false,
        })),
      };

    const kept = answers.get(repository);

    if (kept && Date.now() - kept.at < ANSWER_MS) return { instances: await kept.value };

    const value = Promise.all(members.map((member) => askOne(peers, member, repository)));

    answers.set(repository, { at: Date.now(), value });

    return { instances: await value };
  };
};
