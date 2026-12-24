import type { Context } from '@earendil-works/chord/context';
import type { Ticket } from '@visor/shared/chats/ticket';
import { machineOf } from '@visor/shared/link/vm-address';

import type { LinkService } from '~/server/link/service';
import { createNews, waitWhile } from '~/server/runtime/news';
import type { VmVisors } from '~/server/vm-visors/service';

const HEARD_MS = 2 * 60_000;

export const WORKING = 'running' satisfies Ticket['status'];

export type NewsSources = {
  link: () => Pick<LinkService, 'nowOn' | 'watchLinked' | 'reachesHere'>;
  vmVisors: () => Pick<VmVisors, 'standings'>;
};

export const standingOf = ({
  status,
  completion,
  question,
  failure,
}: Pick<Ticket, 'status' | 'completion' | 'question' | 'failure'>) =>
  `${status}:${Bun.hash(JSON.stringify([completion?.id, question, failure?.at])).toString(36)}`;

export const createRunNews = ({ link, vmVisors }: NewsSources, heardMs = HEARD_MS) => {
  const waitLinked = async (
    same: () => Promise<boolean>,
    ms: number,
    context: Context,
  ): Promise<unknown> => {
    const news = createNews();
    const stop = link().watchLinked(news.tell);

    try {
      return await waitWhile(news, same, ms, context);
    } finally {
      stop();
    }
  };

  return async (url: string, key: string) => {
    const machine = machineOf(url);

    const standing = async () =>
      machine ? (await link().nowOn(machine))?.standings?.[key] : vmVisors().standings.of(key);

    const before = await standing();
    const same = async () => (await standing()) === before;
    const told = before !== undefined && (!machine || link().reachesHere(machine));

    return {
      settling: before !== undefined && !before.startsWith(WORKING),
      within: (unheardMs: number) => (told ? heardMs : unheardMs),
      changed: (ms: number, context: Context) =>
        machine
          ? waitLinked(same, ms, context)
          : waitWhile(vmVisors().standings.news, same, ms, context),
    };
  };
};

export type RunNews = ReturnType<typeof createRunNews>;

export type NewsOfRun = Awaited<ReturnType<RunNews>>;
