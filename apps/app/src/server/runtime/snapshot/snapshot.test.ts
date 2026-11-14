import { expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';
import { sendEntry, withSendNote } from '@visor/shared/send-notes';

import { WORKFLOW_ENTRY } from '@/server/workflow/documents';
import { workflowContext } from '@/server/workflow/transitions';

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
      for (let index = 0; index < 450; index++)
        await tx.appendEntry(conversation.id, {
          kind: 'fixture.message',
          model: [{ role: 'user', content: `message ${index}`, timestamp: index }],
        });
    }, BACKGROUND_CONTEXT);

    const { id } = conversation;
    const latest = await conversation.commit((tx) => readTranscript(tx, id), BACKGROUND_CONTEXT);
    const page = await conversation.commit((tx) => readEarlier(tx, id, 1), BACKGROUND_CONTEXT);
    const rest = await conversation.commit((tx) => readEarlier(tx, id, 2), BACKGROUND_CONTEXT);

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

    // A stage of a pipeline the owner made, which no default lists, is still a stage.
    const custom = workflowContext('code-review');

    await conversation.commit(async (tx) => {
      for (const data of [null, { stage: 'Not A Stage' }, { stage: 7 }, workflow, custom])
        await tx.appendEntry(conversation.id, {
          kind: WORKFLOW_ENTRY,
          data,
          model: [{ role: 'user', content: 'Instructions with no headings', timestamp: 1 }],
        });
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

it('projects stored send outcomes and historical English notes through the same wire shape', async () => {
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
        kind: 'fixture.legacy',
        model: [{ role: 'user', content: withSendNote('Old input', { switched }), timestamp: 1 }],
      });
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
      { text: 'Old input', sendOutcome: { ids: [], switched } },
      { text: 'New input', sendOutcome: { ids: [], switched } },
    ]);
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});
