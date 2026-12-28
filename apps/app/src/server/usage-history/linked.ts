import { getLogger } from '@logtape/logtape';
import { errorCode } from '@visor/shared/fs-errors';
import { LinkedUsageRequestSchema, LinkedUsageSchema } from '@visor/shared/models/usage-history';
import type { LinkedUsage, LinkedUsageRequest } from '@visor/shared/models/usage-history';
import { parseRequest } from '@visor/shared/responses';
import * as z from 'zod/mini';

import type { LinkService } from '~/server/link/service';

import type { ChatSpend } from './history';
import { keptChatsOf, keptRowsOf } from './kept-rows';

const logger = getLogger(['visor', 'usage']);

const names = new Intl.ListFormat('en', { type: 'conjunction' });

type Link = Pick<LinkService, 'view' | 'isAway' | 'askUsage'>;

type Read = { name: string; chats?: ChatSpend[] };

export const parseLinkedUsageAsk = (input: unknown) =>
  parseRequest(LinkedUsageRequestSchema, input, 'Ask for usage over a range this can read.');

export const linkedUsageOf = (chats: readonly ChatSpend[], since: string): LinkedUsage => {
  const rowsOf = (from: readonly ChatSpend[]) =>
    from.flatMap(keptRowsOf).filter(({ day }) => day >= since);

  return {
    own: rowsOf(chats.filter(({ outside }) => !outside)),
    outside: rowsOf(chats.filter(({ outside }) => outside)),
  };
};

const chatsFrom = (url: string, instance: string, { own, outside }: LinkedUsage): ChatSpend[] => [
  ...keptChatsOf(own).map((chat) => ({ ...chat, key: `${url}#${chat.key}`, instance })),
  ...keptChatsOf(outside).map((chat) => ({ ...chat, outside: true as const, instance })),
];

const noteOf = (self: string, read: readonly Read[]) => {
  const missing = read.filter(({ chats }) => !chats).map(({ name }) => name);
  const from = [self, ...read.filter(({ chats }) => chats).map(({ name }) => name)];
  const counted = `From ${names.format(from)}.`;

  if (!missing.length) return counted;

  return `${counted} ${names.format(missing)} couldn't be read, so ${missing.length === 1 ? 'its' : 'their'} usage isn't counted.`;
};

const readMember = async (
  link: Link,
  { url, name }: { url: string; name: string },
  ask: LinkedUsageRequest,
): Promise<Read> => {
  if (link.isAway(url)) return { name };

  const answer = await link.askUsage(url, ask).catch((error: unknown) => {
    logger.info("A linked instance's usage couldn't be read: {code}", {
      code: errorCode(error) ?? 'no answer',
    });

    return undefined;
  });

  const { data } = z.safeParse(LinkedUsageSchema, answer);

  return data ? { name, chats: chatsFrom(url, name, data) } : { name };
};

export const readLinkedUsage = async (
  link: Link,
  ask: LinkedUsageRequest,
): Promise<{ chats: ChatSpend[]; note?: string }> => {
  const view = link.view();

  if (!view.linked) return { chats: [] };

  const self = view.members.find(({ url }) => url === view.self)?.name ?? 'This instance';

  const read = await Promise.all(
    view.members
      .filter(({ url }) => url !== view.self)
      .map((member) => readMember(link, member, ask)),
  );

  return { chats: read.flatMap(({ chats }) => chats ?? []), note: noteOf(self, read) };
};

// oxlint-disable-next-line visor/comments -- how linked instances can share agents' logs
// Two instances on one machine read the same logs, so a session counts from the first that has it.
export const countedOnce = (chats: readonly ChatSpend[]) => {
  const sessions = new Set<string>();

  return chats.filter(({ key, outside }) => {
    if (!outside) return true;

    if (sessions.has(key)) return false;

    sessions.add(key);

    return true;
  });
};
