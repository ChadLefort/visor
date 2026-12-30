import type { Context } from '@earendil-works/chord/context';
import type { ConversationId, ToolExecutionApi, Tx } from '@earendil-works/pi-durable';
import type { PassedWord } from '@visor/shared/link/link';

import { ItemDoc } from './documents';
import type { StoredItem } from './documents';
import { startsTurn } from './repeated-blocks';

export type OwnersMessage = { id: string; at: number };

export type SaidBy = 'owner' | 'cron' | OwnersMessage;

export type StoredWord = OwnersMessage & { from: 'owner' | 'cron'; request?: string };

const KEPT = 10;
const KEPT_PASSED = 50;
const PAGE = 20;

const wordOf = (by: SaidBy, request: string): StoredWord =>
  typeof by === 'string'
    ? { id: request, at: Date.now(), from: by }
    : { id: by.id, at: by.at, from: 'owner' };

export const kickoffRequest = (id: ConversationId) => `kickoff:${id}`;

export const firstWords = (key: string, by?: SaidBy) => ({
  ...(by ? { words: [wordOf(by, key)] } : {}),
  ...(by && typeof by !== 'string' ? { passed: [by.id] } : {}),
});

export const hearWord = async (tx: Tx, item: StoredItem, request: string, by?: SaidBy) => {
  const words = (item.words ?? []).filter(({ from }) => from !== 'cron');
  const word = by && { ...wordOf(by, request), request };
  const known = words.find(({ id }) => id === word?.id);

  if (known?.request && !(await tx.submissionByRequest(item.conversationId, known.request))) {
    known.request = request;
  }

  if (word && !known && !item.passed?.includes(word.id)) {
    words.push(word);

    if (typeof by !== 'string') {
      item.passed = [...(item.passed ?? []), word.id].slice(-KEPT_PASSED);
    }
  }

  item.words = words.slice(-KEPT);
};

export type Words = {
  asked: boolean;
  owner?: OwnersMessage;
  spend: () => void;
};

// oxlint-disable-next-line visor/comments -- call it before the commit writes, as Pi Durable refuses a table read after that, and a queued message has no `entry` until it's read
export const readWords = async (tx: Tx, item: StoredItem): Promise<Words> => {
  const read = new Set<string>();

  for (const { id, request } of item.words ?? []) {
    const sent = request && (await tx.submissionByRequest(item.conversationId, request));

    if (!request || (sent && sent.entry !== undefined)) read.add(id);
  }

  const words = (item.words ?? []).filter(({ id }) => read.has(id));

  const owner = words
    .filter(({ from }) => from === 'owner')
    .toSorted((one, other) => other.at - one.at)[0];

  return {
    asked: words.length > 0,
    ...(owner ? { owner: { id: owner.id, at: owner.at } } : {}),
    spend: () => {
      item.words = (item.words ?? []).filter(({ id }) => !read.has(id));
    },
  };
};

const latestMessage = async (tx: Tx, conversationId: ConversationId) => {
  let page = await tx.scanEntries({ conversationId, order: 'descending' }, PAGE);

  for (;;) {
    const found = page.items.find(startsTurn);

    if (found || !page.next) return found?.id;

    page = await tx.scanEntries({ conversationId, order: 'descending' }, PAGE, page.next);
  }
};

export const isOwnersTurn = async (tx: Tx, id: ConversationId) => {
  const { item } = await tx.doc(ItemDoc, id);
  const latest = await latestMessage(tx, id);

  if (!item || latest === undefined) return false;

  for (const word of item.words ?? []) {
    if (item.passed?.includes(word.id)) continue;

    const sent = await tx.submissionByRequest(id, word.request ?? kickoffRequest(id));

    if (sent?.entry === latest) return true;
  }

  return false;
};

export const moveWords = async (
  tx: Tx,
  item: StoredItem,
  withdrawn: readonly { id: unknown }[],
  request: string,
) => {
  const ids = new Set(withdrawn.map(({ id }) => id));

  for (const word of item.words ?? []) {
    const sent = word.request && (await tx.submissionByRequest(item.conversationId, word.request));

    if (sent && ids.has(sent.id)) word.request = request;
  }
};

// oxlint-disable-next-line visor/comments -- two machines' clocks can differ by minutes, so an age crosses between them, not a time
export const passedWord = ({ id, at }: OwnersMessage): PassedWord => ({
  id,
  age: Math.max(0, Date.now() - at),
});

export const receivedWord = ({ id, age }: PassedWord): OwnersMessage => ({
  id,
  at: Date.now() - age,
});

export const wordsFor = (
  api: Pick<ToolExecutionApi, 'commit' | 'conversationId'>,
  context: Context,
  id: ConversationId = api.conversationId,
): Promise<Pick<Words, 'asked' | 'owner'>> =>
  api.commit(async (tx) => {
    const { item } = await tx.doc(ItemDoc, id);

    if (!item) return { asked: false };

    const { asked, owner } = await readWords(tx, item);

    return { asked, ...(owner ? { owner } : {}) };
  }, context);
