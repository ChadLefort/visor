import type { HomepageStatus } from '@visor/shared/integrations/homepage';
import {
  hasStages,
  isActiveTicket,
  isChat,
  needsOwnerDecision,
  type Ticket,
} from '@visor/shared/types';

import { bearerMatches, createBearerKey } from '~/server/auth/key-hash';
import { localDay } from '~/server/chats/day-chats';
import type { SecretRow } from '~/server/database/secret-rows';

/** A ticket, task or chat by its state; an archived one is left out of the counts. */
type StateItem = Pick<Ticket, 'kind' | 'status' | 'archivedAt'>;

/** A conversation on the board by when it started, archived or not. */
type StartedItem = Pick<Ticket, 'kind' | 'createdAt'>;

type HomepageOptions = {
  row: SecretRow;
  /** The tickets, tasks and chats as the dashboard reads them, which may leave archived ones out. */
  items: () => Promise<StateItem[]>;
  /** Every conversation on the board, read without its runs or transcript, for today's chats. */
  started: () => Promise<StartedItem[]>;
  now?: () => Date;
};

const keyHash = async (row: SecretRow) => {
  const stored = await row.read();

  return stored && typeof stored === 'object' && 'keyHash' in stored
    ? String(stored.keyHash)
    : undefined;
};

// What's working and what needs the owner count open work, as Needs you does. Today's chats count
// every chat started today, including a cron run that archived itself once it finished.
export const homepageStatus = (
  { items, started }: { items: StateItem[]; started: StartedItem[] },
  now: Date,
): HomepageStatus => {
  const open = items.filter((item) => !item.archivedAt);
  const chats = started.filter((item) => isChat(item));
  const today = localDay(now.getTime());

  return {
    working: open.filter((item) => item.status === 'running').length,
    needsYou: open.filter(needsOwnerDecision).length,
    tickets: open.filter((item) => hasStages(item) && isActiveTicket(item)).length,
    chatsToday: chats.filter((chat) => localDay(Date.parse(chat.createdAt)) === today).length,
  };
};

/** Homepage reads Visor's numbers with a key the owner makes here; a new key replaces the old one. */
export const createHomepageService = ({
  row,
  items,
  started,
  now = () => new Date(),
}: HomepageOptions) => ({
  settings: async () => ({ keySet: Boolean(await keyHash(row)) }),
  createKey: async () => {
    const { key, hash } = createBearerKey('vsh');

    await row.write({ keyHash: hash });

    return { key };
  },
  removeKey: async () => {
    await row.write({});

    return { keySet: false };
  },
  /** Undefined when the key is wrong, so the route answers 401 without saying more. */
  status: async (authorization: string | null) => {
    if (!bearerMatches(authorization, await keyHash(row))) return undefined;

    const [states, starts] = await Promise.all([items(), started()]);

    return homepageStatus({ items: states, started: starts }, now());
  },
});
