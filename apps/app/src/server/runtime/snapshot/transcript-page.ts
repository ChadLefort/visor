import type { ConversationId, EntryId, EntryRecord, Tx } from '@earendil-works/pi-durable';

import type { ContextCounter } from '~/server/models/agent';

import { readEntryMessages, TRANSCRIPT_PAGE } from './snapshot-messages';
import type { EntryMessages, TranscriptOptions } from './snapshot-messages';

export type TranscriptPage = {
  entries: readonly EntryMessages[];
  earlier: boolean;
  newest?: EntryId;
  /** The active context's size, unless only the whole context can tell it. */
  contextTokens?: number;
  thinking: boolean;
};

type PageOptions = TranscriptOptions & { count: ContextCounter };

const extendPage = (
  page: TranscriptPage,
  added: readonly EntryRecord[],
  { count, ...options }: PageOptions,
): TranscriptPage => {
  const entries = [...page.entries, ...added.map((entry) => readEntryMessages(entry, options))];

  return {
    entries: entries.slice(-TRANSCRIPT_PAGE),
    earlier: page.earlier || entries.length > TRANSCRIPT_PAGE,
    newest: added.at(-1)?.id ?? page.newest,
    contextTokens: added.reduce(count, page.contextTokens),
    thinking: page.thinking,
  };
};

const entriesAfter = async (tx: Tx, id: ConversationId, newest: EntryId) => {
  if ((await tx.latestEntryId(id)) === newest) return [];

  const { items, next } = await tx.scanEntries(
    { conversationId: id, order: 'ascending', minEntryId: newest },
    TRANSCRIPT_PAGE + 1,
  );

  return items[0]?.id === newest && !next ? items.slice(1) : undefined;
};

// oxlint-disable-next-line visor/comments -- how Pi Durable numbers and keeps entries
/**
 * The latest page of a conversation, read on from `kept` when that is an earlier read of it. Stored
 * entries never change and new ones always come after the newest, so only those are read.
 */
export const readTranscriptPage = async (
  tx: Tx,
  id: ConversationId,
  options: PageOptions,
  kept?: TranscriptPage,
): Promise<TranscriptPage> => {
  const thinking = options.thinking === true;

  if (kept?.newest !== undefined && kept.thinking === thinking) {
    const added = await entriesAfter(tx, id, kept.newest);

    if (added) return added.length ? extendPage(kept, added, options) : kept;
  }

  const { items, next } = await tx.scanEntries(
    { conversationId: id, order: 'descending' },
    TRANSCRIPT_PAGE,
  );

  return extendPage({ entries: [], earlier: Boolean(next), thinking }, items.toReversed(), options);
};
