import { afterEach, expect, spyOn, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import {
  createRegistry,
  defineExtension,
  Harness,
  MemoryStorage,
} from '@earendil-works/pi-durable';
import { defaultMemoryReview } from '@visor/shared/memory';
import { RequestError } from '@visor/shared/responses';
import { eventually } from '@visor/testing/eventually.fixture';

import type { AutomaticRunGate } from '~/server/automation/gate';
import type { ChatTurn } from '~/server/chats/turn';
import { MemoryDoc, verdictOf } from '~/server/memory/documents';

import { reviewPrompt } from './prompt';
import { createMemoryReviewTask, type MemoryReviewDependencies, type ReviewMemory } from './task';

const context = BACKGROUND_CONTEXT;
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const owner = { id: 'owner', username: 'owner', name: 'Owner' };

const bot: ReviewMemory = {
  id: 'memory',
  name: 'Bot memory',
  entries: ['Chell likes tea.', 'Standup is at 9.'],
  stamp: 'bot-1',
};

const site: ReviewMemory = {
  id: '/work/site',
  name: 'site',
  project: '/work/site',
  entries: ['Run bun run check before pushing.'],
  stamp: 'site-1',
};

const answered = (text: string): ChatTurn => ({
  status: 'waiting',
  messages: [{ id: 'reply', role: 'assistant', text }],
});

/** Each memory's answer by id: a turn, or `gone` for a chat that's missing. */
type Answers = Record<string, ChatTurn | 'gone'>;

const ANSWERS: Answers = {
  memory: answered(
    '```json\n[{"entry": 1, "verdict": "current", "reason": "Still true."}, {"entry": 2, "verdict": "outdated", "reason": "Standup moved to 10."}]\n```',
  ),
  '/work/site': answered('[{"entry": 1, "verdict": "repeated", "reason": "AGENTS.md says it."}]'),
};

type Calls = {
  started: { chat: string; memory: string; prompt: string }[];
  /** Which memory each chat checks, kept across a restart. */
  chats: Map<string, string>;
};

const newCalls = (chats = new Map<string, string>()): Calls => ({ started: [], chats });

// Dependencies that record the chats started; `stall` hangs starting one until Visor stops, as if
// it stopped right there.
const dependencies = (
  calls: Calls,
  {
    memories = [bot, site],
    answers = ANSWERS,
    stall,
    gate = async () => undefined,
  }: {
    memories?: ReviewMemory[];
    answers?: Answers;
    stall?: Promise<never>;
    gate?: AutomaticRunGate;
  } = {},
): MemoryReviewDependencies => ({
  memories: async () => memories,
  startChat: async (chat, memory, prompt) => {
    calls.started.push({ chat, memory: memory.id, prompt });
    calls.chats.set(chat, memory.id);

    if (stall) await stall;
  },
  waitForIdle: async () => true,
  readTurn: async (chat) => {
    const answer = answers[calls.chats.get(chat) ?? ''];

    if (!answer || answer === 'gone') throw new RequestError('not-found', 'No such chat.');

    return answer;
  },
  gate,
});

// The Harness clock runs a second every few milliseconds, or `step` at a time.
const open = async (storage: MemoryStorage, review: MemoryReviewDependencies, step = 1000) => {
  const registry = createRegistry();
  const task = createMemoryReviewTask(review);
  let offset = 0;
  const now = () => Date.now() + offset;

  registry.install(defineExtension({ name: 'durable.memory-review', tasks: [task] }));

  const harness = await Harness.open(storage, { models: createModels(), registry, now }, context);
  const root = await harness.root(context);

  const timer = setInterval(() => {
    offset += step;
    harness.resume();
  }, 5);

  harness.resume();

  return { harness, root, task, now, stop: () => clearInterval(timer) };
};

type Opened = Awaited<ReturnType<typeof open>>;

const close = async ({ harness, stop }: Opened) => {
  stop();
  await harness.close(context);
};

type Seed = { force?: boolean; seen?: Record<string, string>; signedIn?: boolean };

const start = ({ root, task, now }: Opened, { force, seen = {}, signedIn = true }: Seed = {}) =>
  root.commit(async (tx) => {
    const state = await tx.doc(MemoryDoc, root.id);

    state.review.settings = { ...defaultMemoryReview('UTC'), enabled: true };
    state.review.revision = 1;
    state.review.seen = seen;

    if (signedIn) state.review.owner = owner;

    state.review.task = await tx.createTask(
      task,
      { revision: 1, at: now(), ...(force ? { force } : {}) },
      { ownership: { kind: 'conversation' }, background: true },
    );
  }, context);

const firstRun = async ({ harness, root }: Opened) =>
  eventually(async () => {
    const stored = await harness.snapshot(MemoryDoc, root.id, context);

    return stored?.review.runs.length ? stored : undefined;
  });

const review = async (
  seed: Seed = {},
  options: Parameters<typeof dependencies>[1] & { step?: number } = {},
) => {
  const calls = newCalls();
  const opened = await open(new MemoryStorage(), dependencies(calls, options), options.step);

  cleanup.push(() => close(opened));
  await start(opened, seed);

  const state = await firstRun(opened);

  return { calls, state, run: state.review.runs[0] };
};

test('a review records a verdict for each entry and sleeps until the next one', async () => {
  const { calls, state, run } = await review();

  expect(calls.started.map((chat) => chat.memory)).toEqual(['memory', '/work/site']);
  expect(calls.started[0]?.prompt).toBe(reviewPrompt(bot));
  expect(run).toMatchObject({ outcome: 'reviewed', checked: 3, flagged: 2 });
  expect(run?.error).toBeUndefined();
  expect(run?.chats).toEqual(calls.started.map(({ chat, memory }) => ({ memory, chat })));
  expect(verdictOf(state, 'memory', 'Standup is at 9.')).toMatchObject({
    verdict: 'outdated',
    reason: 'Standup moved to 10.',
  });
  expect(verdictOf(state, '/work/site', site.entries[0] ?? '')?.verdict).toBe('repeated');
  expect(state.review.seen).toEqual({ memory: 'bot-1', '/work/site': 'site-1' });
  expect(state.review.running).toBeUndefined();
  expect(state.review.nextAt).toBeGreaterThan(Date.parse(run?.at ?? ''));
});

test('a scheduled review passes over memories that haven’t changed', async () => {
  const { calls, run } = await review({ seen: { memory: 'bot-1' } });

  expect(calls.started.map((chat) => chat.memory)).toEqual(['/work/site']);
  expect(run).toMatchObject({ outcome: 'reviewed', checked: 1 });
});

test('with nothing changed a scheduled review skips, while Review now checks again', async () => {
  const seen = { memory: 'bot-1', '/work/site': 'site-1' };
  const scheduled = await review({ seen });

  expect(scheduled.run).toMatchObject({
    outcome: 'skipped',
    error: 'Nothing changed since the last review.',
  });
  expect(scheduled.calls.started).toEqual([]);

  const forced = await review({ seen, force: true });

  expect(forced.run?.outcome).toBe('reviewed');
  expect(forced.calls.started).toHaveLength(2);
});

test('paused, a scheduled review skips with the reason while Review now still runs', async () => {
  const gate = async () => 'Automatic runs are paused.';
  const scheduled = await review({}, { gate });

  expect(scheduled.run).toMatchObject({ outcome: 'skipped', error: 'Automatic runs are paused.' });
  expect(scheduled.calls.started).toEqual([]);

  const forced = await review({ force: true }, { gate });

  expect(forced.run?.outcome).toBe('reviewed');
  expect(forced.calls.started).toHaveLength(2);
});

test('a memory whose chat fails or answers badly is passed over and checked next time', async () => {
  for (const answer of [
    answered('Everything looks fine to me.'),
    { ...answered('[]'), failed: true as const },
    'gone' as const,
  ]) {
    const { state, run } = await review({}, { answers: { ...ANSWERS, memory: answer } });

    expect(run).toMatchObject({ outcome: 'reviewed', checked: 1, flagged: 1 });
    expect(run?.error).toContain('Bot memory');
    expect(state.review.seen).toEqual({ '/work/site': 'site-1' });
    expect(verdictOf(state, 'memory', 'Chell likes tea.')).toBeUndefined();
  }
});

test('a review where no memory gets verdicts fails', async () => {
  const { run, state } = await review({}, { answers: {} });

  expect(run).toMatchObject({
    outcome: 'failed',
    checked: 0,
    error: 'The review chat for Bot memory is gone.',
  });
  expect(state.review.running).toBeUndefined();
});

test('a chat that doesn’t answer in time is given up on', async () => {
  const working: ChatTurn = { status: 'running', messages: [] };

  const { run } = await review(
    {},
    { answers: { memory: working, '/work/site': working }, step: 60_000 },
  );

  expect(run).toMatchObject({
    outcome: 'failed',
    error: 'The review of Bot memory didn’t finish in time.',
  });
  expect(run?.chats).toHaveLength(2);
});

test('a review saved while signed out fails without starting chats', async () => {
  const { calls, run } = await review({ signedIn: false });

  expect(run).toMatchObject({
    outcome: 'failed',
    error: 'Save the review settings while signed in.',
  });
  expect(calls.started).toEqual([]);
});

test('a review cut short while starting a chat doesn’t start it again', async () => {
  const storage = new MemoryStorage();
  const keepStorage = spyOn(storage, 'close').mockResolvedValue(undefined);
  const before = newCalls();
  const stopped = Promise.withResolvers<never>();

  const first = await open(
    storage,
    dependencies(before, { memories: [bot], stall: stopped.promise }),
  );

  await start(first);
  await eventually(() => before.started.length > 0);

  first.stop();

  const closing = first.harness.close(context);

  stopped.reject(new Error('Visor stopped.'));
  await closing;
  keepStorage.mockRestore();

  const after = newCalls(before.chats);
  const second = await open(storage, dependencies(after, { memories: [bot] }));

  cleanup.push(() => close(second));

  const state = await firstRun(second);

  expect(after.started).toEqual([]);
  expect(state.review.runs[0]).toMatchObject({ outcome: 'reviewed', checked: 2 });
  expect(state.review.runs[0]?.chats).toEqual([
    { memory: 'memory', chat: before.started[0]?.chat },
  ]);
});

test('a review that saving replaced records its run but leaves the schedule alone', async () => {
  const calls = newCalls();
  const release = Promise.withResolvers<void>();

  const opened = await open(new MemoryStorage(), {
    ...dependencies(calls, { memories: [bot] }),
    startChat: async (chat, memory) => {
      calls.started.push({ chat, memory: memory.id, prompt: '' });
      calls.chats.set(chat, memory.id);
      await release.promise;
    },
  });

  cleanup.push(() => close(opened));
  await start(opened);
  await eventually(() => calls.started.length > 0);

  await opened.root.commit(async (tx) => {
    const state = await tx.doc(MemoryDoc, opened.root.id);

    state.review.revision = 2;
    state.review.nextAt = 42;
  }, context);

  release.resolve();

  const state = await firstRun(opened);
  const id = state.review.task;

  expect(state.review.runs[0]).toMatchObject({ outcome: 'reviewed', checked: 2 });
  expect(state.review.nextAt).toBe(42);
  expect(state.review.running).toBeUndefined();

  if (!id) throw new Error('The review has no task.');

  expect((await opened.harness.waitForTask(id, context)).state.outcome).toMatchObject({
    status: 'completed',
    result: 'done',
  });
});
