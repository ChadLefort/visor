import { afterEach, expect, spyOn, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import {
  createRegistry,
  defineExtension,
  Harness,
  MemoryStorage,
} from '@earendil-works/pi-durable';
import { defaultHeartbeat } from '@visor/shared/crons/heartbeat';
import { RequestError } from '@visor/shared/responses';
import { eventually } from '@visor/testing/eventually.fixture';

import { HeartbeatDoc } from './documents';
import type { Signal } from './signals';
import { createHeartbeatTask } from './task';
import type { HeartbeatDependencies } from './task';

const context = BACKGROUND_CONTEXT;
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const meeting: Signal = { id: 'calendar:standup', text: 'Standup soon', urgent: true };

const feedback: Signal = {
  id: 'feedback:PROJ-1:1',
  text: 'New review comments',
  handoff: {
    key: 'PROJ-1',
    about: 'New review comments',
    pull: { repository: 'example/site', number: 9, title: 'Rename', url: 'https://example.test/9' },
    part: 'reviewer: Call it formatDate.',
  },
};

type Calls = { started: string[]; handed: string[]; sent: string[] };

const dependencies = (
  calls: Calls,
  signals: Signal[],
  stall?: 'startChat' | 'handOff' | 'send',
  stopped?: Promise<never>,
): HeartbeatDependencies => {
  const stalled = () => stopped;

  return {
    collect: async () => ({ signals, unread: [] }),
    startChat: async (chat) => {
      calls.started.push(chat);

      if (stall === 'startChat') await stalled();
    },
    message: async () => {},
    handOff: async (_key, _content, _pull, requestId) => {
      calls.handed.push(requestId);

      if (stall === 'handOff') await stalled();

      return true;
    },
    readTurn: async () => ({
      status: 'waiting',
      messages: [{ id: 'reply', role: 'assistant', text: 'Standup in 10 minutes.' }],
    }),
    waitForIdle: async () => true,
    send: async (_chat, text) => {
      calls.sent.push(text);

      if (stall === 'send') await stalled();
    },
    gate: async () => undefined,
  };
};

const open = async (storage: MemoryStorage, heartbeat: HeartbeatDependencies) => {
  const registry = createRegistry();
  const task = createHeartbeatTask(heartbeat);

  registry.install(defineExtension({ name: 'durable.heartbeat', tasks: [task] }));

  const harness = await Harness.open(storage, { models: createModels(), registry }, context);
  const root = await harness.root(context);

  harness.resume();

  return { harness, root, task };
};

const restartDuring = async (stall: 'startChat' | 'handOff' | 'send', signals: Signal[]) => {
  const storage = new MemoryStorage();
  const keepStorage = spyOn(storage, 'close').mockResolvedValue(undefined);
  const before: Calls = { started: [], handed: [], sent: [] };
  const stopped = Promise.withResolvers<never>();
  const first = await open(storage, dependencies(before, signals, stall, stopped.promise));

  await first.root.commit(async (tx) => {
    const state = await tx.doc(HeartbeatDoc, first.root.id);

    state.settings = { ...defaultHeartbeat('UTC'), enabled: true };
    state.revision = 1;
    state.owner = { id: 'owner', username: 'owner', name: 'Owner' };
    state.task = await tx.createTask(
      first.task,
      { revision: 1, at: Date.now(), force: true },
      { ownership: { kind: 'conversation' }, background: true },
    );
  }, context);

  const reached = { startChat: before.started, handOff: before.handed, send: before.sent }[stall];

  await eventually(() => reached.length > 0);

  const closing = first.harness.close(context);

  stopped.reject(new Error('Visor stopped.'));
  await closing;
  keepStorage.mockRestore();

  const after: Calls = { started: [], handed: [], sent: [] };
  const second = await open(storage, dependencies(after, signals));

  cleanup.push(() => second.harness.close(context));

  const state = await eventually(async () => {
    const stored = await second.harness.snapshot(HeartbeatDoc, second.root.id, context);

    return stored?.beats.length ? stored : undefined;
  });

  return { before, after, beat: state.beats[0], state };
};

test('a check cut short while asking holds its news for the next check', async () => {
  const { after, beat, state } = await restartDuring('startChat', [meeting]);

  expect(after.started).toEqual([]);
  expect(beat).toMatchObject({ outcome: 'failed', error: 'Visor restarted during the check.' });
  expect(state.held.map((signal) => signal.id)).toEqual([meeting.id]);
});

test('feedback cut short while handed over is handed again with the same request', async () => {
  const { before, after } = await restartDuring('handOff', [feedback]);

  expect(before.handed).toHaveLength(1);
  expect(after.handed).toEqual(before.handed);
});

test('a message cut short while sending isn’t called sent or sent again', async () => {
  const { after, beat, state } = await restartDuring('send', [meeting]);

  expect(after.sent).toEqual([]);
  expect(beat).toMatchObject({
    outcome: 'failed',
    error: 'Visor restarted while sending this, so Discord may not have it.',
  });
  expect(state.lastSentAt).toBeUndefined();
  expect(state.held.map((signal) => signal.id)).toEqual([meeting.id]);
});

const firstBeat = async (heartbeat: HeartbeatDependencies, force: boolean) => {
  const { harness, root, task } = await open(new MemoryStorage(), heartbeat);

  cleanup.push(() => harness.close(context));

  await root.commit(async (tx) => {
    const state = await tx.doc(HeartbeatDoc, root.id);

    state.settings = { ...defaultHeartbeat('UTC'), enabled: true };
    state.revision = 1;
    state.owner = { id: 'owner', username: 'owner', name: 'Owner' };
  }, context);

  const checked = async (beats: number) => {
    await root.commit(async (tx) => {
      (await tx.doc(HeartbeatDoc, root.id)).task = await tx.createTask(
        task,
        { revision: 1, at: Date.now(), ...(force ? { force } : {}) },
        { ownership: { kind: 'conversation' }, background: true },
      );
    }, context);

    return eventually(async () => {
      const stored = await harness.snapshot(HeartbeatDoc, root.id, context);

      return stored?.beats.length === beats ? stored : undefined;
    });
  };

  const state = await checked(1);

  return { beat: state.beats[0], state, again: () => checked(2) };
};

const pausedCheck = async (force: boolean) => {
  const calls: Calls = { started: [], handed: [], sent: [] };

  const { beat } = await firstBeat(
    { ...dependencies(calls, [meeting]), gate: async () => 'Automatic runs are paused.' },
    force,
  );

  return { calls, beat };
};

test('paused, a scheduled check skips with the reason while Check now still runs', async () => {
  const scheduled = await pausedCheck(false);

  expect(scheduled.beat).toMatchObject({
    outcome: 'skipped',
    error: 'Automatic runs are paused.',
  });
  expect(scheduled.calls.started).toEqual([]);

  const forced = await pausedCheck(true);

  expect(forced.beat?.outcome).toBe('sent');
  expect(forced.calls.started).toHaveLength(1);
});

test('a reply that throws records a failed beat and schedules the next check', async () => {
  const calls: Calls = { started: [], handed: [], sent: [] };

  const { beat, state } = await firstBeat(
    {
      ...dependencies(calls, [meeting]),
      readTurn: async () => ({ status: 'running', messages: [] }),
      waitForIdle: async () => {
        throw new Error('The chat went away.');
      },
    },
    true,
  );

  expect(beat).toMatchObject({ outcome: 'failed', error: 'The chat went away.' });
  expect(state.held.map((signal) => signal.id)).toEqual([meeting.id]);
  expect(state.nextAt).toBeGreaterThan(Date.now());
});

test('a chat deleted before it answers fails the check at once and holds its news', async () => {
  const calls: Calls = { started: [], handed: [], sent: [] };
  let waits = 0;

  const { beat, state } = await firstBeat(
    {
      ...dependencies(calls, [meeting]),
      readTurn: async () => {
        throw new RequestError('not-found', 'No such chat.');
      },
      waitForIdle: async () => {
        waits++;

        return true;
      },
    },
    true,
  );

  expect(beat).toMatchObject({ outcome: 'failed', error: 'Today’s heartbeat chat is gone.' });
  expect(state.held.map((signal) => signal.id)).toEqual([meeting.id]);
  expect(waits).toBe(0);
});

test('feedback handed over before asking fails is remembered, so no later check hands it again', async () => {
  const calls: Calls = { started: [], handed: [], sent: [] };

  const { beat, state, again } = await firstBeat(
    {
      ...dependencies(calls, [feedback]),
      startChat: async () => {
        throw new Error('No model.');
      },
    },
    true,
  );

  expect(beat).toMatchObject({ outcome: 'failed', error: 'No model.' });
  expect(state.seen).toEqual([feedback.id]);
  expect(state.held.map((signal) => signal.id)).toEqual([feedback.id]);

  const later = await again();

  expect(later.held.map((signal) => signal.id)).toEqual([feedback.id]);
  expect(calls.handed).toHaveLength(1);
});
