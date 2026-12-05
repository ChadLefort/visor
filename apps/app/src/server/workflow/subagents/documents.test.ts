import { expect, it } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import {
  createRegistry,
  defineExtension,
  defineTask,
  Harness,
  MemoryStorage,
} from '@earendil-works/pi-durable';

import { abortTask, startBackgroundTask } from '~/server/runtime/harness';

import { AgentsDoc, publicAgents } from './documents';
import type { StoredAgent } from './documents';

const idle = defineTask<null, { phase: 'idle' }, null>({
  name: 'test.idle-agent',
  version: 1,
  initial: () => ({ phase: 'idle' }),
  phases: {
    idle: async (_task, runtime, context) => {
      await runtime.commit(
        async () =>
          ({ status: 'terminal', outcome: { status: 'completed', result: null } }) as const,
        context,
      );
    },
  },
  abort: abortTask,
});

it('lists running agents first, then the most recent to finish, each with its status label', async () => {
  const registry = createRegistry();

  registry.install(defineExtension({ name: 'test-agents', tasks: [idle] }));

  const harness = await Harness.open(
    new MemoryStorage(),
    { models: createModels(), registry },
    BACKGROUND_CONTEXT,
  );

  try {
    const conversation = await harness.root(BACKGROUND_CONTEXT);

    await conversation.commit(async (tx) => {
      const live = await startBackgroundTask(tx, idle, null);
      const stored = (await tx.doc(AgentsDoc, conversation.id)).agents;

      const add = async (
        id: string,
        status: StoredAgent['status'],
        extra: Partial<StoredAgent>,
      ) => {
        const child = await tx.createConversation({ ownership: { kind: 'ownerless' } });

        stored[id] = {
          id,
          role: 'investigator',
          assignment: id,
          status,
          conversationId: child.id,
          ...extra,
        };
      };

      await add('early', 'reported', { endedAt: 100 });
      await add('working', 'running', { task: String(live) });
      await add('late', 'reported', { endedAt: 300 });
      await add('failed', 'blocked', { endedAt: 200 });
    }, BACKGROUND_CONTEXT);

    const agents = await conversation.commit(
      (tx) => publicAgents(tx, conversation.id),
      BACKGROUND_CONTEXT,
    );

    expect(agents.map(({ id, status, statusLabel }) => [id, status, statusLabel])).toEqual([
      ['working', 'running', 'Working'],
      ['late', 'reported', 'Result ready'],
      ['failed', 'blocked', 'Blocked'],
      ['early', 'reported', 'Result ready'],
    ]);
    expect(agents.some((agent) => 'endedAt' in agent || 'prompt' in agent)).toBe(false);
  } finally {
    await harness.close(BACKGROUND_CONTEXT);
  }
});
