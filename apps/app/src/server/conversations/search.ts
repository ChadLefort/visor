import { setImmediate as nextTurn } from 'node:timers/promises';

import type { Context } from '@earendil-works/chord/context';
import type { Conversation, ConversationId, Harness } from '@earendil-works/pi-durable';
import { isChat } from '@visor/shared/chats/ticket';
import { ownKey } from '@visor/shared/object-keys';

import { readTranscript } from '~/server/runtime/snapshot/snapshot';
import { BoardDoc, ItemDoc } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';

type ChatMatch = { key: string; title: string; updatedAt: string; snippet: string };

const AROUND = 160;
const PLACES = 3;
const LOOKED_AT = 50;

const placesOf = (text: string, term: string) => {
  const places: number[] = [];

  for (
    let at = text.indexOf(term);
    at >= 0 && places.length < LOOKED_AT;
    at = text.indexOf(term, at + term.length)
  ) {
    places.push(at);
  }

  return places;
};

/** The places where the rarest of the words come together, in the order they were said. */
const bestPlaces = (text: string, terms: readonly string[]) => {
  const found = terms.flatMap((term) => {
    const places = placesOf(text, term);

    return places.map((at) => ({ at, weight: 1 / places.length }));
  });

  const ranked = found
    .map(({ at }) => ({
      at,
      score: found.reduce(
        (sum, other) => sum + other.weight * Math.max(0, 1 - Math.abs(other.at - at) / AROUND),
        0,
      ),
    }))
    .toSorted((a, b) => b.score - a.score || a.at - b.at);

  const chosen: number[] = [];

  for (const { at } of ranked) {
    if (chosen.length === PLACES) break;

    if (chosen.every((other) => Math.abs(other - at) > 2 * AROUND)) chosen.push(at);
  }

  return chosen.toSorted((a, b) => a - b);
};

const snippet = (text: string, terms: readonly string[]) => {
  const places = bestPlaces(text.toLowerCase(), terms);

  const parts = (places.length ? places : [0]).map((at) =>
    text
      .slice(Math.max(0, at - AROUND), at + AROUND)
      .replaceAll(/\s+/g, ' ')
      .trim(),
  );

  const first = places[0] ?? 0;
  const last = places.at(-1) ?? 0;

  return `${first > AROUND ? '…' : ''}${parts.join(' … ')}${last + AROUND < text.length ? '…' : ''}`;
};

const occurrences = (text: string, term: string) => text.split(term).length - 1;

type TranscriptLine = Awaited<ReturnType<typeof readTranscript>>['messages'][number];

const speakerLine = ({ role, text, source, agent, shell }: TranscriptLine) => {
  if (shell && !shell.shared) return [];

  if (role === 'user' && source === 'agent') return [`${agent}: ${text}`];

  if (role === 'user') return [`Owner: ${text}`];

  return role === 'assistant' ? [`Visor: ${text}`] : [];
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
    let best: (Omit<ChatMatch, 'snippet'> & { text: string; score: number })[] = [];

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

      best = [...best, { key, ...chat, score }]
        .toSorted((a, b) => b.score - a.score || b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, limit);
    }

    return best.map(({ score: _score, text, ...match }): ChatMatch => ({
      ...match,
      snippet: snippet(text, terms),
    }));
  };

export type ChatSearch = ReturnType<typeof createChatSearch>;
