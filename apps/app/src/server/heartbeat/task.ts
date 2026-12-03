import { randomUUID } from 'node:crypto';

import type { Context } from '@earendil-works/chord/context';
import { defineTask } from '@earendil-works/pi-durable';
import type { TaskRuntime } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import type { HeartbeatBeat, HeartbeatSettings } from '@visor/shared/crons/heartbeat';
import { newChatKey } from '@visor/shared/tasks/local-tasks';
import type { Message } from '@visor/shared/types';

import type { OwnerPrincipal } from '~/server/auth/principal';
import type { AutomaticRunGate } from '~/server/automation/gate';
import { linkDayChat, localDay } from '~/server/chats/day-chats';
import type { IdleChatWait } from '~/server/chats/read-turn';
import { turnFinished, turnMessages } from '~/server/chats/turn';
import type { ChatTurn } from '~/server/chats/turn';
import { lastAssistantText } from '~/server/chats/turn-end';
import { abortTask } from '~/server/runtime/harness';
import { unlessGone } from '~/server/workflow/documents';

import { checkPrompt, dayIntro, decide, isQuiet } from './decide';
import { HeartbeatDoc, recordBeat } from './documents';
import type { HeartbeatState } from './documents';
import { feedbackPrompt } from './feedback';
import type { Handoff, Signal } from './signals';
import { nextBeat } from './windows';

const logger = getLogger(['visor', 'heartbeat', 'task']);
const POLL_MS = 1000;

const REPLY_WAIT_MS = 10 * 60_000;

export type Collected = { signals: Signal[]; unread: string[] };

export type HeartbeatDependencies = {
  collect: (settings: HeartbeatSettings, now: number) => Promise<Collected>;
  startChat: (
    chat: string,
    day: string,
    content: string,
    settings: HeartbeatSettings,
    owner: OwnerPrincipal,
  ) => Promise<unknown>;
  message: (chat: string, content: string, requestId: string) => Promise<unknown>;
  handOff: (key: string, content: string, pull: string, requestId: string) => Promise<boolean>;
  readTurn: (chat: string) => Promise<ChatTurn>;
  waitForIdle: IdleChatWait;
  send: (chat: string, text: string) => Promise<void>;
  gate: AutomaticRunGate;
};

/**
 * `force` is Check now from the Bot page: its first check skips the hours and the quiet stretch,
 * and the schedule carries on after it while the heartbeat is on.
 */
type HeartbeatInput = { revision: number; at: number; force?: boolean };

type Reply = {
  phase: 'reply';
  at: number;
  chat: string;
  after?: string;
  news: Signal[];
  giveUp: number;
};

type Checkpoint = { phase: 'wait'; at: number } | Reply;

type Runtime = TaskRuntime<HeartbeatInput, Checkpoint, string, object>;

type Check = {
  dependencies: HeartbeatDependencies;
  runtime: Runtime;
  context: Context;
  input: HeartbeatInput;
};

const errorText = (error: unknown) =>
  (error instanceof Error ? error.message : 'The check failed.').slice(0, 300);

const lastReply = (messages: Message[]) => lastAssistantText(messages) ?? '';

const read = async ({ runtime, context }: Check) =>
  runtime.snapshot(HeartbeatDoc, runtime.conversationId, context);

const current = (state: HeartbeatState | undefined, input: HeartbeatInput) =>
  state?.settings && state.revision === input.revision && (state.settings.enabled || input.force)
    ? state.settings
    : undefined;

const retire = ({ runtime, context }: Check) =>
  runtime.commit(
    () => ({ status: 'terminal', outcome: { status: 'completed', result: 'replaced' } }),
    context,
  );

const iso = (time: number) => new Date(time).toISOString();

type Memory = Pick<HeartbeatState, 'seen' | 'held' | 'lastSentAt'>;

/**
 * Records the check and sleeps until the next one. A task that saving or Check now replaced still
 * records what it did, but leaves what's been seen and held, and the schedule, to the new one.
 */
const finish = (
  { runtime, context, input }: Check,
  { beat, memory }: { beat?: HeartbeatBeat; memory?: Partial<Memory> },
) =>
  runtime.commit(async (tx) => {
    const state = await tx.doc(HeartbeatDoc, runtime.conversationId);

    if (beat && state.settings) recordBeat(state, beat);

    if (memory && state.revision === input.revision) Object.assign(state, memory);

    const settings = current(state, input);
    const next = settings?.enabled ? nextBeat(runtime.now(), settings) : undefined;

    if (settings) state.nextAt = next;

    return next
      ? { status: 'sleeping', until: next, checkpoint: { phase: 'wait', at: next } }
      : { status: 'terminal', outcome: { status: 'completed', result: 'done' } };
  }, context);

const holdNews = (
  check: Check,
  { at, seen, news, error }: { at: number; seen: string[]; news: Signal[]; error?: string },
) =>
  finish(check, {
    memory: { seen, held: news },
    beat: {
      at: iso(at),
      outcome: error ? 'failed' : 'held',
      noticed: news.map((signal) => signal.text),
      ...(error ? { error } : {}),
    },
  });

const ask = async (
  { dependencies, runtime, context }: Check,
  {
    state,
    settings,
    news,
    at,
    turn,
  }: {
    state: HeartbeatState;
    settings: HeartbeatSettings;
    news: Signal[];
    at: number;
    turn?: ChatTurn;
  },
) => {
  const day = localDay(runtime.now(), settings.timeZone);
  const prompt = checkPrompt(news, settings.instructions);
  const known = state.days[day];

  if (known && turn) {
    await dependencies.message(known, prompt, `heartbeat:${at}`);

    return { chat: known, after: turn.messages.at(-1)?.id, day };
  }

  if (!state.owner) throw new Error('Save the heartbeat settings while signed in.');

  const chat = await runtime.memo(`chat:${at}`, newChatKey(), context);

  await dependencies.startChat(chat, day, dayIntro(prompt), settings, state.owner);

  return { chat, day };
};

const awaitReply = (
  { runtime, context, input }: Check,
  {
    at,
    asked,
    seen,
    news,
  }: {
    at: number;
    asked: Awaited<ReturnType<typeof ask>>;
    seen: string[];
    news: Signal[];
  },
) =>
  runtime.commit(async (tx) => {
    const stored = await tx.doc(HeartbeatDoc, runtime.conversationId);

    linkDayChat(stored.days, asked.day, asked.chat);

    if (stored.revision === input.revision) {
      stored.seen = seen;
      stored.held = [];
    }

    return {
      status: 'sleeping',
      until: runtime.now() + POLL_MS,
      checkpoint: {
        phase: 'reply',
        at,
        chat: asked.chat,
        ...(asked.after ? { after: asked.after } : {}),
        news,
        giveUp: runtime.now() + REPLY_WAIT_MS,
      },
    };
  }, context);

// Today's chat as it stands. Only a chat that's gone, like one cleaned up, starts a new one; any
// other failure ends the check, which tries again next time.
const todaysTurn = (dependencies: HeartbeatDependencies, chat: string) =>
  unlessGone(dependencies.readTurn(chat));

const handoffsOf = (signals: Signal[]) =>
  signals.flatMap((signal) => (signal.handoff ? [signal.handoff] : []));

// Hands one conversation its new feedback, once per check. The request id is kept, so an
// invocation after a restart hands it again and Pi Durable drops the repeat. A later check's id is
// its own, so checks failing again after passing are handed over again.
const handOne = async (
  { dependencies, runtime, context }: Check,
  { at, key, signals }: { at: number; key: string; signals: Signal[] },
): Promise<'handed' | 'waiting' | 'failed'> => {
  const handoffs: Handoff[] = handoffsOf(signals);
  const pull = handoffs[0]?.pull;

  if (!pull) return 'handed';

  const ids = signals.map((signal) => signal.id).join(' ');
  const request = await runtime.memo(`handoff:${at}:${ids}`, randomUUID(), context);

  const content = feedbackPrompt(
    pull,
    handoffs.map((handoff) => handoff.part),
  );

  return dependencies
    .handOff(key, content, pull.url, `heartbeat-fix:${request}`)
    .then((handed) => (handed ? 'handed' : 'waiting'))
    .catch((error: unknown) => {
      logger.warn('Heartbeat feedback could not reach {key}: {error}', { key, error });

      return 'failed' as const;
    });
};

const handOff = async (
  task: Check,
  { at, signals, seen }: { at: number; signals: Signal[]; seen: string[] },
) => {
  const known = new Set(seen);
  const fresh = signals.filter((signal) => signal.handoff && !known.has(signal.id));
  const failed = new Set<string>();
  const waiting = new Set<string>();

  for (const key of new Set(handoffsOf(fresh).map((handoff) => handoff.key))) {
    const mine = fresh.filter((signal) => signal.handoff?.key === key);
    const result = await handOne(task, { at, key, signals: mine });

    if (result === 'failed') for (const signal of mine) failed.add(signal.id);

    if (result === 'waiting') for (const signal of mine) waiting.add(signal.id);
  }

  return signals
    .filter((signal) => !waiting.has(signal.id))
    .map((signal) =>
      failed.has(signal.id) && signal.handoff
        ? {
            ...signal,
            text: `${signal.handoff.about}; Visor couldn't hand it to ${signal.handoff.key}`,
          }
        : signal,
    );
};

const check = async (task: Check, at: number) => {
  const { dependencies, runtime, context, input } = task;
  const state = await read(task);
  const settings = current(state, input);

  if (!state || !settings) return retire(task);

  const now = runtime.now();
  const force = input.force === true && at === input.at;
  // Check now runs anyway, like a cron's Run now.
  const skip = force ? undefined : await dependencies.gate('a heartbeat check');

  if (skip) return finish(task, { beat: { at: iso(now), outcome: 'skipped', error: skip } });

  const collected = await dependencies.collect(settings, now);

  if ((await read(task))?.revision !== input.revision) return retire(task);

  const signals = await handOff(task, { at, signals: collected.signals, seen: state.seen });

  const decision = decide(signals, state, {
    now,
    quietMinutes: settings.quietMinutes,
    unread: collected.unread,
    force,
  });

  if (decision.action !== 'ask') {
    return finish(task, {
      memory: { seen: decision.seen, held: decision.held },
      beat: {
        at: iso(now),
        outcome: decision.action === 'hold' ? 'held' : 'nothing',
        ...(decision.held.length ? { noticed: decision.held.map((signal) => signal.text) } : {}),
      },
    });
  }

  const { seen, news } = decision;
  const known = state.days[localDay(now, settings.timeZone)];
  const turn = known ? await todaysTurn(dependencies, known) : undefined;

  // A check that would queue behind another turn waits for the next one, so it reads its own answer.
  if (turn?.status === 'running') return holdNews(task, { at: now, seen, news });

  const claim = randomUUID();

  // Only the first invocation asks; one after a restart can't tell what was asked, so it holds.
  if ((await runtime.memo(`ask:${at}`, claim, context)) !== claim) {
    return holdNews(task, { at: now, seen, news, error: 'Visor restarted during the check.' });
  }

  if ((await read(task))?.revision !== input.revision) return retire(task);

  const asked = await ask(task, { state, settings, news, at, turn });

  return awaitReply(task, { at, asked, seen, news });
};

const outcomeOf = async (
  { dependencies, runtime, context }: Check,
  { checkpoint, turn }: { checkpoint: Reply; turn?: ChatTurn },
): Promise<Pick<HeartbeatBeat, 'outcome' | 'error'>> => {
  if (!turn) return { outcome: 'failed', error: 'Today’s heartbeat chat is gone.' };

  const reply = turnFinished(turn, checkpoint.after)
    ? lastReply(turnMessages(turn, checkpoint.after))
    : '';

  if (!reply) return { outcome: 'failed', error: 'Visor didn’t answer the check in time.' };

  if (isQuiet(reply)) return { outcome: 'quiet' };

  const claim = randomUUID();

  // One after a restart can't tell whether Discord got it, so it doesn't send it again or call it
  // sent; the news is held like any failed send.
  if ((await runtime.memo(`send:${checkpoint.at}`, claim, context)) !== claim) {
    return {
      outcome: 'failed',
      error: 'Visor restarted while sending this, so Discord may not have it.',
    };
  }

  return dependencies
    .send(checkpoint.chat, reply)
    .then(() => ({ outcome: 'sent' as const }))
    .catch((error: unknown) => ({ outcome: 'failed' as const, error: errorText(error) }));
};

const deliver = async (task: Check, checkpoint: Reply) => {
  const { dependencies, runtime, context, input } = task;

  const turn = await dependencies
    .readTurn(checkpoint.chat)
    .catch(
      () =>
        /* An unreadable turn stays pending until the heartbeat's delivery deadline. */ undefined,
    );

  const waiting = !turn || !turnFinished(turn, checkpoint.after);

  if (waiting && runtime.now() < checkpoint.giveUp) {
    const idle = await dependencies.waitForIdle(
      checkpoint.chat,
      checkpoint.giveUp - runtime.now(),
      context,
    );

    return runtime.sleepUntil(runtime.now() + (idle ? POLL_MS : 0), checkpoint, context);
  }

  const settings = (await read(task))?.settings;

  if (!settings || (!settings.enabled && !input.force)) return retire(task);

  return settle(task, checkpoint, await outcomeOf(task, { checkpoint, turn }));
};

const settle = (task: Check, checkpoint: Reply, result: Pick<HeartbeatBeat, 'outcome' | 'error'>) =>
  finish(task, {
    memory: {
      ...(result.outcome === 'sent' ? { lastSentAt: task.runtime.now() } : {}),
      ...(result.outcome === 'failed' ? { held: checkpoint.news } : {}),
    },
    beat: {
      at: iso(checkpoint.at),
      ...result,
      noticed: checkpoint.news.map((signal) => signal.text),
      chat: checkpoint.chat,
    },
  });

const deliverOrFail = async (task: Check, checkpoint: Reply) => {
  try {
    await deliver(task, checkpoint);
  } catch (error) {
    if (task.runtime.signal.aborted) throw error;

    await settle(task, checkpoint, { outcome: 'failed', error: errorText(error) });
  }
};

const waitAndCheck = async (task: Check, at: number) => {
  const { runtime, context } = task;

  if (at > runtime.now()) return runtime.sleepUntil(at, { phase: 'wait', at }, context);

  try {
    await check(task, at);
  } catch (error) {
    if (runtime.signal.aborted) throw error;

    await finish(task, { beat: { at: iso(at), outcome: 'failed', error: errorText(error) } });
  }
};

export const createHeartbeatTask = (dependencies: HeartbeatDependencies) =>
  defineTask<HeartbeatInput, Checkpoint, string>({
    name: 'durable.heartbeat',
    version: 1,
    initial: ({ at }) => ({ phase: 'wait', at }),
    phases: {
      wait: async (task, runtime, context) => {
        await waitAndCheck(
          { dependencies, runtime, context, input: task.input },
          task.state.checkpoint.at,
        );
      },
      reply: async (task, runtime, context) => {
        await deliverOrFail(
          { dependencies, runtime, context, input: task.input },
          task.state.checkpoint,
        );
      },
    },
    abort: abortTask,
  });

export type HeartbeatTask = ReturnType<typeof createHeartbeatTask>;
