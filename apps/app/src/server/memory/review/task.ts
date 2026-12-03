import { randomUUID } from 'node:crypto';

import type { Context } from '@earendil-works/chord/context';
import { defineTask } from '@earendil-works/pi-durable';
import type { TaskRuntime } from '@earendil-works/pi-durable';
import { isFlaggedVerdict } from '@visor/shared/agents/memory';
import type { MemoryReviewRun, MemoryReviewSettings } from '@visor/shared/agents/memory';
import { RequestError } from '@visor/shared/responses';
import { newChatKey } from '@visor/shared/tasks/local-tasks';

import type { OwnerPrincipal } from '~/server/auth/principal';
import type { AutomaticRunGate } from '~/server/automation/gate';
import type { IdleChatWait } from '~/server/chats/read-turn';
import { turnFinished } from '~/server/chats/turn';
import type { ChatTurn } from '~/server/chats/turn';
import { lastAssistantText } from '~/server/chats/turn-end';
import { MemoryDoc, recordRun, recordVerdicts } from '~/server/memory/documents';
import type { MemoryState } from '~/server/memory/documents';
import { abortTask } from '~/server/runtime/harness';

import { parseVerdicts, reviewPrompt } from './prompt';
import type { ParsedVerdict } from './prompt';
import { nextReview } from './schedule';

const POLL_MS = 1000;

const REPLY_WAIT_MS = 10 * 60_000;

export type ReviewMemory = {
  id: string;
  name: string;
  project?: string;
  entries: string[];
  stamp: string;
};

export type MemoryReviewDependencies = {
  memories: () => Promise<ReviewMemory[]>;
  startChat: (
    chat: string,
    memory: ReviewMemory,
    prompt: string,
    settings: MemoryReviewSettings,
    owner: OwnerPrincipal,
  ) => Promise<unknown>;
  readTurn: (chat: string) => Promise<ChatTurn>;
  waitForIdle: IdleChatWait;
  gate: AutomaticRunGate;
};

/**
 * `force` is Review now: its first review skips the gate and checks memories that haven't changed,
 * and the schedule carries on after it while the review is on.
 */
type ReviewInput = { revision: number; at: number; force?: boolean };

type Pending = ReviewMemory & { chat: string; giveUp: number };

type Tally = Pick<MemoryReviewRun, 'checked' | 'flagged' | 'error'> & {
  chats: { memory: string; chat: string }[];
};

type Review = {
  phase: 'review';
  at: number;
  queue: ReviewMemory[];
  tally: Tally;
  pending?: Pending;
};

type Checkpoint = { phase: 'wait'; at: number } | Review;

type Runtime = TaskRuntime<ReviewInput, Checkpoint, string, object>;

type Run = {
  dependencies: MemoryReviewDependencies;
  runtime: Runtime;
  context: Context;
  input: ReviewInput;
};

const NOTHING_CHANGED = 'Nothing changed since the last review.';

const errorText = (error: unknown) =>
  (error instanceof Error ? error.message : 'The review failed.').slice(0, 300);

const iso = (time: number) => new Date(time).toISOString();

const read = async ({ runtime, context }: Run) =>
  runtime.snapshot(MemoryDoc, runtime.conversationId, context);

const current = (review: MemoryState['review'] | undefined, input: ReviewInput) =>
  review?.settings && review.revision === input.revision && (review.settings.enabled || input.force)
    ? review.settings
    : undefined;

const retire = ({ runtime, context, input }: Run) =>
  runtime.commit(async (tx) => {
    const { review } = await tx.doc(MemoryDoc, runtime.conversationId);

    if (review.running === input.revision) delete review.running;

    return { status: 'terminal', outcome: { status: 'completed', result: 'replaced' } };
  }, context);

const finish = ({ runtime, context, input }: Run, run: MemoryReviewRun) =>
  runtime.commit(async (tx) => {
    const state = await tx.doc(MemoryDoc, runtime.conversationId);

    recordRun(state, run);

    // A review that replaced this one mid-run is still checking entries.
    if (state.review.running === input.revision) delete state.review.running;

    const settings = current(state.review, input);
    const next = settings?.enabled ? nextReview(runtime.now(), settings) : undefined;

    if (settings) state.review.nextAt = next;

    return next
      ? { status: 'sleeping', until: next, checkpoint: { phase: 'wait', at: next } }
      : { status: 'terminal', outcome: { status: 'completed', result: 'done' } };
  }, context);

const skipped = (at: number, error: string): MemoryReviewRun => ({
  at: iso(at),
  outcome: 'skipped',
  checked: 0,
  flagged: 0,
  error,
});

const begin = (
  { runtime, context, input }: Run,
  { at, queue }: { at: number; queue: ReviewMemory[] },
) =>
  runtime.commit(async (tx) => {
    const state = await tx.doc(MemoryDoc, runtime.conversationId);

    if (!current(state.review, input)) {
      if (state.review.running === input.revision) delete state.review.running;

      return { status: 'terminal', outcome: { status: 'completed', result: 'replaced' } };
    }

    state.review.running = input.revision;

    return {
      status: 'running',
      checkpoint: { phase: 'review', at, queue, tally: { checked: 0, flagged: 0, chats: [] } },
    };
  }, context);

const check = async (run: Run, at: number) => {
  const { dependencies, runtime, input } = run;
  const state = await read(run);

  if (!current(state?.review, input)) return retire(run);

  const now = runtime.now();
  const force = input.force === true && at === input.at;
  const skip = force ? undefined : await dependencies.gate('a memory review');

  if (skip) return finish(run, skipped(now, skip));

  const memories = await dependencies.memories();
  const seen = state?.review.seen ?? {};
  const queue = force ? memories : memories.filter((memory) => seen[memory.id] !== memory.stamp);

  if (!queue.length) return finish(run, skipped(now, NOTHING_CHANGED));

  return begin(run, { at: now, queue });
};

const endRun = (run: Run, { at, tally }: Review, error = tally.error) =>
  finish(run, {
    at: iso(at),
    outcome: tally.checked > 0 ? 'reviewed' : 'failed',
    checked: tally.checked,
    flagged: tally.flagged,
    ...(tally.chats.length ? { chats: tally.chats } : {}),
    ...(error ? { error } : {}),
  });

const passOver = (
  { runtime, context }: Run,
  { pending: _pending, ...review }: Review,
  error: string,
) =>
  runtime.commit(
    () => ({
      status: 'running',
      checkpoint: { ...review, tally: { ...review.tally, error: review.tally.error ?? error } },
    }),
    context,
  );

/**
 * Starts the chat that checks the next memory. Only the first invocation starts it; one after a
 * restart can't tell whether it did, so it looks for the chat under the same key instead.
 */
const startNext = async (run: Run, review: Review) => {
  const { dependencies, runtime, context } = run;
  const [memory, ...queue] = review.queue;

  if (!memory) return endRun(run, review);

  const state = await read(run);
  const settings = state?.review.settings;

  // A save or Review now replaced this review: the next one checks what's left.
  if (state?.review.revision !== run.input.revision) return endRun(run, review);

  if (!state?.review.owner || !settings) {
    throw new Error('Save the review settings while signed in.');
  }

  const chat = await runtime.memo(`chat:${review.at}:${memory.id}`, newChatKey(), context);
  const claim = randomUUID();

  if ((await runtime.memo(`start:${review.at}:${memory.id}`, claim, context)) === claim) {
    try {
      await dependencies.startChat(
        chat,
        memory,
        reviewPrompt(memory),
        settings,
        state.review.owner,
      );
    } catch (error) {
      if (runtime.signal.aborted) throw error;

      return passOver(run, { ...review, queue }, errorText(error));
    }
  }

  const tally = { ...review.tally, chats: [...review.tally.chats, { memory: memory.id, chat }] };
  const pending = { ...memory, chat, giveUp: runtime.now() + REPLY_WAIT_MS };

  return runtime.sleepUntil(runtime.now() + POLL_MS, { ...review, queue, tally, pending }, context);
};

const turnOf = async (dependencies: MemoryReviewDependencies, chat: string) => {
  try {
    return await dependencies.readTurn(chat);
  } catch (error) {
    if (error instanceof RequestError && error.code === 'not-found') return 'gone' as const;

    return undefined;
  }
};

// Records the memory's verdicts against its entries as sent, never the file as it is now.
const record = (
  { runtime, context }: Run,
  { pending, ...review }: Review & { pending: Pending },
  verdicts: ParsedVerdict[],
) =>
  runtime.commit(async (tx) => {
    const state = await tx.doc(MemoryDoc, runtime.conversationId);

    const found = verdicts.flatMap(({ entry, verdict, reason }) => {
      const text = pending.entries[entry - 1];

      return text === undefined ? [] : [{ text, verdict, ...(reason ? { reason } : {}) }];
    });

    recordVerdicts(state, pending.id, found, iso(runtime.now()));
    state.review.seen[pending.id] = pending.stamp;

    const tally = {
      ...review.tally,
      checked: review.tally.checked + found.length,
      flagged:
        review.tally.flagged + found.filter(({ verdict }) => isFlaggedVerdict(verdict)).length,
    };

    return { status: 'running', checkpoint: { ...review, tally } };
  }, context);

const collect = async (run: Run, review: Review & { pending: Pending }) => {
  const { dependencies, runtime, context } = run;
  const { pending } = review;
  const turn = await turnOf(dependencies, pending.chat);

  if (turn === 'gone') return passOver(run, review, `The review chat for ${pending.name} is gone.`);

  if (!turn || !turnFinished(turn)) {
    // Waits for the chat to settle without committing meanwhile, then looks again shortly.
    if (runtime.now() < pending.giveUp) {
      const idle = await dependencies.waitForIdle(
        pending.chat,
        pending.giveUp - runtime.now(),
        context,
      );

      return runtime.sleepUntil(runtime.now() + (idle ? POLL_MS : 0), review, context);
    }

    return passOver(run, review, `The review of ${pending.name} didn’t finish in time.`);
  }

  if (turn.failed) return passOver(run, review, `The review of ${pending.name} failed.`);

  const verdicts = parseVerdicts(lastAssistantText(turn.messages) ?? '', pending.entries.length);

  if (!verdicts?.length) {
    return passOver(run, review, `The review of ${pending.name} didn’t answer with verdicts.`);
  }

  return record(run, review, verdicts);
};

const reviewNext = async (run: Run, review: Review) => {
  try {
    await (review.pending
      ? collect(run, { ...review, pending: review.pending })
      : startNext(run, review));
  } catch (error) {
    if (run.runtime.signal.aborted) throw error;

    await endRun(run, review, errorText(error));
  }
};

const waitAndCheck = async (run: Run, at: number) => {
  const { runtime, context } = run;

  if (at > runtime.now()) return runtime.sleepUntil(at, { phase: 'wait', at }, context);

  try {
    await check(run, at);
  } catch (error) {
    if (runtime.signal.aborted) throw error;

    await finish(run, {
      at: iso(at),
      outcome: 'failed',
      checked: 0,
      flagged: 0,
      error: errorText(error),
    });
  }
};

export const createMemoryReviewTask = (dependencies: MemoryReviewDependencies) =>
  defineTask<ReviewInput, Checkpoint, string>({
    name: 'durable.memory-review',
    version: 1,
    initial: ({ at }) => ({ phase: 'wait', at }),
    phases: {
      wait: async (task, runtime, context) => {
        await waitAndCheck(
          { dependencies, runtime, context, input: task.input },
          task.state.checkpoint.at,
        );
      },
      review: async (task, runtime, context) => {
        await reviewNext(
          { dependencies, runtime, context, input: task.input },
          task.state.checkpoint,
        );
      },
    },
    abort: abortTask,
  });

export type MemoryReviewTask = ReturnType<typeof createMemoryReviewTask>;
