import { setImmediate as nextTurn } from 'node:timers/promises';

import type { Context } from '@earendil-works/chord/context';
import type { Conversation, ConversationId, Harness } from '@earendil-works/pi-durable';
import { isChat } from '@visor/shared/chats/ticket';
import { ownKey } from '@visor/shared/object-keys';

import { readTranscript } from '~/server/runtime/snapshot/snapshot';
import { BoardDoc, ItemDoc } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';

type ChatMatch = { key: string; title: string; updatedAt: string; snippet: string };

const SNIPPET = 160;

const snippet = (text: string, at: number) => {
  const start = Math.max(0, at - SNIPPET);
  const end = Math.min(text.length, at + SNIPPET);

  return `${start ? '…' : ''}${text.slice(start, end).replaceAll(/\s+/g, ' ').trim()}${end < text.length ? '…' : ''}`;
};

const occurrences = (text: string, term: string) => text.split(term).length - 1;

type TranscriptLine = Awaited<ReturnType<typeof readTranscript>>['messages'][number];

const speakerLine = ({ role, text, source, agent, shell }: TranscriptLine) => {
  if (shell && !shell.shared) return [];

  if (role === 'user' && source === 'agent') return [`${agent}: ${text}`];

  if (role === 'user') return [`Owner: ${text}`];

  return role === 'assistant' ? [`Visor: ${text}`] : [];
};

const firstMatch = (text: string, terms: string[]) => {
  const lower = text.toLowerCase();
  const found = terms.map((term) => lower.indexOf(term)).filter((index) => index >= 0);

  return found.length ? Math.min(...found) : 0;
};

// A memory review's reply is its verdicts and reasons, written from what a repository holds.
const findable = (item: StoredItem | null | undefined): item is StoredItem =>
  Boolean(item && isChat(item) && item.origin !== 'memory');

export const createChatFinder =
  (harness: () => Harness, root: () => Conversation) => async (key: string, context: Context) => {
    const tickets = (await harness().snapshot(BoardDoc, root().id, context))?.tickets ?? {};
    const known = ownKey(tickets, key);
    const id = known && tickets[known];

    return Boolean(id && findable((await harness().snapshot(ItemDoc, id, context))?.item));
  };

export const createChatSearch =
  (harness: () => Harness, root: () => Conversation) =>
  async (query: string, exclude: ConversationId, context: Context, limit = 5) => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const board = await harness().snapshot(BoardDoc, root().id, context);
    const matches: (ChatMatch & { score: number })[] = [];

    for (const [key, id] of Object.entries(board?.tickets ?? {})) {
      if (id === exclude) continue;

      await nextTurn();

      const chat = await harness().commit(async (tx) => {
        const { item } = await tx.doc(ItemDoc, id);

        if (!findable(item)) return undefined;

        const { messages } = await readTranscript(tx, id);

        return {
          title: item.summary,
          updatedAt: item.updatedAt,
          text: messages.flatMap(speakerLine).join('\n'),
        };
      }, context);

      if (!chat) continue;

      const haystack = `${chat.title}\n${chat.text}`.toLowerCase();
      const score = terms.reduce((sum, term) => sum + occurrences(haystack, term), 0);

      if (!score) continue;

      matches.push({
        key,
        title: chat.title,
        updatedAt: chat.updatedAt,
        snippet: snippet(chat.text, firstMatch(chat.text, terms)),
        score,
      });
    }

    return matches
      .sort((a, b) => b.score - a.score || b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit)
      .map(({ score: _score, ...match }) => match);
  };

export type ChatSearch = ReturnType<typeof createChatSearch>;
