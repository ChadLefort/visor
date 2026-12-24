import { expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import {
  CompactionEntry,
  createRegistry,
  Harness,
  LiveDoc,
  MemoryStorage,
  UserEntry,
} from '@earendil-works/pi-durable';
import type { LiveState } from '@earendil-works/pi-durable';
import { sendEntry } from '@visor/shared/composer/send-notes';

import { readClaudeArtifacts, recordClaudeArtifact } from '~/server/claude-artifacts/documents';
import { WORKFLOW_ENTRY } from '~/server/workflow/documents';
import { workflowContext } from '~/server/workflow/transitions';

import { readEarlier, readTranscript } from './snapshot';

it('pages back through a conversation longer than the latest messages', async () => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    BACKGROUND_CONTEXT,
  );

  try {
    const conversation = await harness.root(BACKGROUND_CONTEXT);

    await conversation.commit(async (tx) => {
      for (let index = 0; index < 450; index++) {
        await tx.appendEntry(conversation.id, {
          kind: 'fixture.message',
          model: [{ role: 'user', content: `message ${index}`, timestamp: index }],
        });
      }
    }, BACKGROUND_CONTEXT);

    const { id } = conversation;
    const latest = await conversation.commit((tx) => readTranscript(tx, id), BACKGROUND_CONTEXT);

    const page = await conversation.commit(
      (tx) => readEarlier(tx, id, { pages: 1 }),
      BACKGROUND_CONTEXT,
    );

    const rest = await conversation.commit(
      (tx) => readEarlier(tx, id, { pages: 2 }),
      BACKGROUND_CONTEXT,
    );

    expect(latest.earlier).toBe(true);
    expect(latest.messages[0]?.text).toBe('message 250');
    expect(page.earlier).toBe(true);
    expect(page.messages[0]?.text).toBe('message 50');
    expect(page.messages.at(-1)?.text).toBe('message 249');
    expect(rest.earlier).toBeUndefined();
    expect(rest.messages).toHaveLength(250);
    expect(rest.messages[0]?.text).toBe('message 0');
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});

it('reads on from the entry a page starts at, past entries that show nothing', async () => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    BACKGROUND_CONTEXT,
  );

  try {
    const conversation = await harness.root(BACKGROUND_CONTEXT);
    const { id } = conversation;

    const append = (count: number, text?: string) =>
      conversation.commit(async (tx) => {
        for (let index = 0; index < count; index++) {
          await tx.appendEntry(id, {
            kind: 'fixture.message',
            ...(text
              ? { model: [{ role: 'user', content: `${text} ${index}`, timestamp: index }] }
              : {}),
          });
        }
      }, BACKGROUND_CONTEXT);

    const before = async (entry: string | undefined) =>
      conversation.commit(
        (tx) => readEarlier(tx, id, { before: Number(entry) }),
        BACKGROUND_CONTEXT,
      );

    await append(50, 'first');
    await append(450);
    await append(300, 'later');

    const latest = await conversation.commit((tx) => readTranscript(tx, id), BACKGROUND_CONTEXT);

    await append(30, 'new');

    const page = await before(latest.before);
    const rest = await before(page.before);

    expect(latest.messages[0]?.text).toBe('later 100');
    expect(page.messages.map(({ text }) => text)).toEqual(
      Array.from({ length: 100 }, (_, index) => `later ${index}`),
    );
    expect(rest.messages).toHaveLength(50);
    expect(rest.before).toBeUndefined();
    expect(await before('1')).toEqual({ messages: [] });
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});

it('reads persisted workflow metadata and leaves historical or invalid entries readable', async () => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    BACKGROUND_CONTEXT,
  );

  try {
    const conversation = await harness.root(BACKGROUND_CONTEXT);

    const workflow = workflowContext('research', {
      key: 'task-1',
      summary: 'General task',
      description: 'A short brief.',
    });

    const custom = workflowContext('code-review');

    await conversation.commit(async (tx) => {
      for (const data of [null, { stage: 'Not A Stage' }, { stage: 7 }, workflow, custom]) {
        await tx.appendEntry(conversation.id, {
          kind: WORKFLOW_ENTRY,
          data,
          model: [{ role: 'user', content: 'Instructions with no headings', timestamp: 1 }],
        });
      }
    }, BACKGROUND_CONTEXT);

    const { messages } = await conversation.commit(
      (tx) => readTranscript(tx, conversation.id),
      BACKGROUND_CONTEXT,
    );

    expect(messages.map((message) => message.workflow)).toEqual([
      undefined,
      undefined,
      undefined,
      workflow,
      custom,
    ]);
    expect(
      messages.every(
        (message) =>
          message.source === 'workflow' && message.text === 'Instructions with no headings',
      ),
    ).toBe(true);
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});

it('projects stored send outcomes through the wire shape', async () => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    BACKGROUND_CONTEXT,
  );

  try {
    const conversation = await harness.root(BACKGROUND_CONTEXT);
    const switched = { provider: 'fixture', modelId: 'fixture', thinkingLevel: 'high' as const };
    const modern = sendEntry('New input', { switched });

    if (!modern) throw new Error('Expected send metadata');

    await conversation.commit(async (tx) => {
      await tx.appendEntry(conversation.id, {
        ...modern,
        model: [
          { role: 'user', content: 'Wording of the model projection can change', timestamp: 2 },
        ],
      });
    }, BACKGROUND_CONTEXT);

    const { messages } = await conversation.commit(
      (tx) => readTranscript(tx, conversation.id),
      BACKGROUND_CONTEXT,
    );

    expect(messages.map(({ text, sendOutcome }) => ({ text, sendOutcome }))).toEqual([
      { text: 'New input', sendOutcome: { ids: [], switched } },
    ]);
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});

const thinkingReply = {
  role: 'assistant' as const,
  content: [
    { type: 'thinking' as const, thinking: '  Check the tests first.  ' },
    { type: 'thinking' as const, thinking: 'sealed', thinkingSignature: 'sig', redacted: true },
    { type: 'text' as const, text: 'They pass.' },
  ],
  api: 'anthropic-messages' as const,
  provider: 'anthropic',
  model: 'fixture',
  usage: {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  },
  stopReason: 'stop' as const,
  timestamp: 1,
};

it('shows thinking only to a reader that asks for it, never a redacted block', async () => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    BACKGROUND_CONTEXT,
  );

  try {
    const conversation = await harness.root(BACKGROUND_CONTEXT);
    const { id } = conversation;

    await conversation.commit(async (tx) => {
      await tx.appendEntry(id, { kind: 'fixture.reply', model: [thinkingReply] });
      (await tx.doc(LiveDoc, id)).generation = {
        attempt: 1,
        message: {
          ...thinkingReply,
          content: [
            { type: 'thinking', thinking: 'Now the docs.' },
            { type: 'text', text: 'Next' },
          ],
        },
      };
    }, BACKGROUND_CONTEXT);

    const read = (thinking?: boolean) =>
      conversation.commit((tx) => readTranscript(tx, id, { thinking }), BACKGROUND_CONTEXT);

    const [hidden, shown] = await Promise.all([read(), read(true)]);

    expect(hidden.messages.map(({ text, thinking }) => ({ text, thinking }))).toEqual([
      { text: 'They pass.', thinking: undefined },
    ]);
    expect(hidden.partial).toBe('Next');
    expect(hidden.partialThinking).toBeUndefined();
    expect(shown.messages.map(({ text, thinking }) => ({ text, thinking }))).toEqual([
      { text: '', thinking: 'Check the tests first.' },
      { text: 'They pass.', thinking: undefined },
    ]);
    expect(shown.partialThinking).toBe('Now the docs.');
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});

type GenerationMessage = NonNullable<NonNullable<LiveState['generation']>['message']>;

it("says a streaming reply's text has ended once a tool call follows it", async () => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    BACKGROUND_CONTEXT,
  );

  try {
    const conversation = await harness.root(BACKGROUND_CONTEXT);
    const { id } = conversation;

    const streaming = async (content: GenerationMessage['content']) => {
      await conversation.commit(async (tx) => {
        (await tx.doc(LiveDoc, id)).generation = {
          attempt: 1,
          message: { ...thinkingReply, content },
        };
      }, BACKGROUND_CONTEXT);

      return conversation.commit((tx) => readTranscript(tx, id), BACKGROUND_CONTEXT);
    };

    const text = { type: 'text' as const, text: 'Writing the test.' };
    const call = { type: 'toolCall' as const, id: 'call-1', name: 'write', arguments: {} };

    expect(await streaming([text])).not.toHaveProperty('partialEnded');
    expect(await streaming([text, call])).toMatchObject({
      partial: 'Writing the test.',
      partialEnded: true,
    });
    expect(await streaming([call])).toMatchObject({ partial: '' });
    expect(await streaming([call])).not.toHaveProperty('partialEnded');
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});

it('attaches Claude artifact cards across earlier and latest pages using the latest persisted title', async () => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    BACKGROUND_CONTEXT,
  );

  try {
    const conversation = await harness.root(BACKGROUND_CONTEXT);
    const { id } = conversation;

    await conversation.commit(async (tx) => {
      await tx.appendEntry(id, {
        kind: 'fixture.tool',
        model: [
          {
            role: 'toolResult',
            toolCallId: 'call-1',
            toolName: 'claude_artifact',
            content: [
              {
                type: 'text',
                text: 'Published Claude artifact "Draft v1" at https://claude.ai/code/artifact/art1.',
              },
            ],
            isError: false,
            timestamp: 1,
          },
        ],
      });

      for (let index = 0; index < 205; index++) {
        await tx.appendEntry(id, {
          kind: 'fixture.message',
          model: [{ role: 'user', content: `filler ${index}`, timestamp: index + 2 }],
        });
      }

      await tx.appendEntry(id, {
        kind: 'fixture.tool',
        model: [
          {
            role: 'toolResult',
            toolCallId: 'call-2',
            toolName: 'bash',
            content: [
              {
                type: 'text',
                text: 'Published artifact "From bash" at https://claude.ai/artifact/art2.',
              },
            ],
            isError: false,
            timestamp: 300,
          },
        ],
      });

      await recordClaudeArtifact(tx, id, {
        id: 'art1',
        title: 'Renamed v2',
        url: 'https://claude.ai/code/artifact/art1',
      });
    }, BACKGROUND_CONTEXT);

    const latest = await conversation.commit((tx) => readTranscript(tx, id), BACKGROUND_CONTEXT);

    const earlier = await conversation.commit(
      (tx) => readEarlier(tx, id, { pages: 1 }),
      BACKGROUND_CONTEXT,
    );

    const stored = await conversation.commit(
      (tx) => readClaudeArtifacts(tx, id),
      BACKGROUND_CONTEXT,
    );

    expect(earlier.messages[0]?.artifacts).toEqual([
      { id: 'art1', title: 'Renamed v2', url: 'https://claude.ai/code/artifact/art1' },
    ]);
    expect(latest.messages.at(-1)?.artifacts).toEqual([
      { id: 'art2', title: 'From bash', url: 'https://claude.ai/artifact/art2' },
    ]);
    expect(stored).toEqual([
      { id: 'art1', title: 'Renamed v2', url: 'https://claude.ai/code/artifact/art1' },
    ]);
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});

it('projects compaction entries as a system row by entry kind instead of matching user text', async () => {
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry: createRegistry() },
    BACKGROUND_CONTEXT,
  );

  try {
    const conversation = await harness.root(BACKGROUND_CONTEXT);
    const { id } = conversation;

    const wrapped =
      'The conversation history before this point was compacted into the following summary:\n\n<summary>\n## Goal\nShip compaction display.\n</summary>';

    const quoted =
      'The conversation history before this point was compacted into the following summary:\n\n<summary>\nQuoted by owner.\n</summary>';

    const { first, second } = await conversation.commit(async (tx) => {
      const initial = await tx.appendEntry(UserEntry, id, {
        model: [{ role: 'user', content: 'Fix the login bug', timestamp: 1 }],
      });

      const first = await tx.appendEntry(CompactionEntry, id, {
        head: initial.id,
        data: { reason: 'threshold' },
        model: [{ role: 'user', content: [{ type: 'text', text: wrapped }], timestamp: 2 }],
      });

      const second = await tx.appendEntry(CompactionEntry, id, {
        head: initial.id,
        data: { reason: 'manual' },
        model: [{ role: 'user', content: 'Custom hook summary', timestamp: 3 }],
      });

      await tx.appendEntry(UserEntry, id, {
        model: [{ role: 'user', content: quoted, timestamp: 4 }],
      });

      return { first, second };
    }, BACKGROUND_CONTEXT);

    const { messages } = await conversation.commit(
      (tx) => readTranscript(tx, id),
      BACKGROUND_CONTEXT,
    );

    expect(
      messages.map(({ id: messageId, role, text }) => ({ id: messageId, role, text })),
    ).toEqual([
      { id: messages[0]?.id, role: 'user', text: 'Fix the login bug' },
      { id: `${first.id}:compacted`, role: 'system', text: 'Conversation compacted' },
      { id: `${second.id}:compacted`, role: 'system', text: 'Conversation compacted' },
      { id: messages[3]?.id, role: 'user', text: quoted },
    ]);
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});
