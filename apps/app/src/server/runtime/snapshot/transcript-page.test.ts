import { expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import {
  CompactionEntry,
  createRegistry,
  Harness,
  MemoryStorage,
} from '@earendil-works/pi-durable';
import type { Conversation, EntryDraft } from '@earendil-works/pi-durable';

import { estimateActiveContext, loadContextCounter } from '~/server/models/agent';

import { TRANSCRIPT_PAGE } from './snapshot-messages';
import { readTranscriptPage } from './transcript-page';
import type { TranscriptPage } from './transcript-page';

const context = BACKGROUND_CONTEXT;

const asks = (content: string): EntryDraft => ({
  kind: 'fixture.message',
  model: [{ role: 'user', content, timestamp: 1 }],
});

const answers = (tokens: number, stopReason: 'stop' | 'aborted' = 'stop'): EntryDraft => ({
  kind: 'fixture.reply',
  model: [
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'Is it safe?' },
        { type: 'text', text: 'The chamber is open.' },
      ],
      api: 'anthropic-messages',
      provider: 'fixture',
      model: 'fixture',
      usage: {
        input: tokens,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        totalTokens: tokens,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
      },
      stopReason,
      timestamp: 2,
    },
  ],
});

const append = (conversation: Conversation, drafts: EntryDraft[]) =>
  conversation.commit(async (tx) => {
    const ids = [];

    for (const draft of drafts) ids.push((await tx.appendEntry(conversation.id, draft)).id);

    return ids;
  }, context);

const openPages = async () => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    context,
  );

  const count = await loadContextCounter();

  return {
    harness,
    conversation: await harness.root(context),
    // The page read on from the kept one, once it's the same as one read from nothing.
    follow: async (conversation: Conversation, kept?: TranscriptPage, thinking = false) => {
      const read = (from?: TranscriptPage) =>
        conversation.commit(
          (tx) => readTranscriptPage(tx, conversation.id, { count, thinking }, from),
          context,
        );

      const page = await read(kept);

      expect(page).toEqual(await read());

      return page;
    },
  };
};

it('reads on to the same page as one read from nothing', async () => {
  const { harness, conversation, follow } = await openPages();

  try {
    let page = await follow(conversation);

    expect(page.entries).toEqual([]);
    await append(conversation, [asks('One'), answers(100)]);
    page = await follow(conversation, page);
    await append(conversation, [asks('Two')]);
    page = await follow(conversation, page);
    expect(await follow(conversation, page)).toBe(page);
    page = await follow(conversation, page, true);
    expect(page.entries[1]?.messages[0]?.thinking).toBe('Is it safe?');

    await append(
      conversation,
      Array.from({ length: TRANSCRIPT_PAGE - 1 }, (_, index) => asks(`Fill ${index}`)),
    );
    page = await follow(conversation, page);
    expect(page.earlier).toBe(true);
    expect(page.entries).toHaveLength(TRANSCRIPT_PAGE);

    await append(
      conversation,
      Array.from({ length: TRANSCRIPT_PAGE + 50 }, (_, index) => asks(`More ${index}`)),
    );
    page = await follow(conversation, page);

    const [kept] = await append(conversation, [asks('Kept')]);

    if (!kept) throw new Error('Missing the kept entry.');

    await conversation.commit(
      (tx) =>
        tx.appendEntry(CompactionEntry, conversation.id, {
          head: kept,
          data: { reason: 'manual' },
          model: [{ role: 'user', content: 'Summary', timestamp: 3 }],
        }),
      context,
    );
    page = await follow(conversation, page);

    const fork = await conversation.fork(kept, { ownership: { kind: 'ownerless' } }, context);
    let forked = await follow(fork);

    await append(fork, [asks('In the fork'), answers(50)]);
    forked = await follow(fork, forked);
    expect(forked.entries.at(-2)?.messages[0]?.text).toBe('In the fork');
    await append(conversation, [asks('Not in the fork')]);
    expect(await follow(fork, forked)).toBe(forked);
  } finally {
    await harness.close(context);
  }
});

it("counts the active context on as the whole one does, and only when it's sure", async () => {
  const { harness, conversation, follow } = await openPages();

  try {
    let page = await follow(conversation);

    const counted = async (drafts: EntryDraft[]) => {
      const ids = await append(conversation, drafts);

      page = await follow(conversation, page);

      const whole = await estimateActiveContext(await conversation.context(context));

      expect(page.contextTokens ?? whole).toBe(whole);

      return { sure: page.contextTokens !== undefined, ids };
    };

    const { sure, ids } = await counted([asks('One')]);
    const [first] = ids;

    if (!first) throw new Error('Missing the first entry.');

    expect(sure).toBe(false);
    expect((await counted([answers(100)])).sure).toBe(true);
    expect((await counted([asks('Something longer'), answers(9, 'aborted')])).sure).toBe(true);

    const omit = { kind: 'fixture.edit', edits: [{ target: first, action: 'omit' as const }] };

    expect((await counted([omit])).sure).toBe(false);
    expect((await counted([asks('After the edit')])).sure).toBe(false);
    expect((await counted([answers(80), asks('And on')])).sure).toBe(true);
  } finally {
    await harness.close(context);
  }
});
