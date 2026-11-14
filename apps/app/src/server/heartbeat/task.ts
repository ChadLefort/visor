import { randomUUID } from 'node:crypto';

import type { Context } from '@earendil-works/chord/context';
import { defineTask, type TaskRuntime } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import type { HeartbeatBeat, HeartbeatSettings } from '@visor/shared/heartbeat';
import { RequestError } from '@visor/shared/responses';
import { newChatKey } from '@visor/shared/tasks/local-tasks';
import type { Message } from '@visor/shared/types';

import type { OwnerPrincipal } from '@/server/auth/principal';
import type { AutomaticRunGate } from '@/server/automation/gate';
import { linkDayChat, localDay } from '@/server/chats/day-chats';
import type { IdleChatWait } from '@/server/chats/read-turn';
import { type ChatTurn, lastAssistantText, turnFinished, turnMessages } from '@/server/chats/turn';
import { abortTask } from '@/server/runtime/harness';

import { checkPrompt, dayIntro, decide, isQuiet } from './decide';
import { HeartbeatDoc, type HeartbeatState, recordBeat } from './documents';
import { feedbackPrompt } from './feedback';
import type { Handoff, Signal } from './signals';
import { nextBeat } from './windows';

const logger = getLogger(['visor', 'heartbeat', 'task']);
const POLL_MS = 1000;

/** How long a check waits on the model before giving up on it. */
const REPLY_WAIT_MS = 10 * 60_000;

/** What each source shows now, and the id prefixes of sources that couldn't be read. */
export type Collected = { signals: Signal[]; unread: string[] };

export type HeartbeatDependencies = {
  collect: (settings: HeartbeatSettings, now: number) => Promise<Collected>;
  /** Starts the day's chat under `chat`, on the heartbeat's model, with its first check. */
  startChat: (
    chat: string,
    day: string,
    content: string,
    settings: HeartbeatSettings,
    owner: OwnerPrincipal,
  ) => Promise<unknown>;
  message: (chat: string, content: string, requestId: string) => Promise<unknown>;
  /**
   * Gives a conversation its pull request's feedback and holds its pushes for the owner; false when
   * the conversation is waiting on the owner, so it isn't handed anything yet.
   */
  handOff: (key: string, content: string, pull: string, requestId: string) => Promise<boolean>;
  readTurn: (chat: string) => Promise<ChatTurn>;
  waitForIdle: IdleChatWait;
  send: (chat: string, text: string) => Promise<void>;
  /** Why scheduled checks skip now: automatic runs are paused or over the day's spend cap. */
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
  /** The chat's last message before the check, so only the check's answer is read. */
  after?: string;
  /** Held again if it doesn't go out, so a later check tries again. */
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

// Keeps the news for a later check, as when the day's chat is busy or the check was cut short.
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

// Asks the day's chat about the news: a follow-up when today's chat is there, otherwise a new one.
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
    /** Today's chat as it stands, when there is one. */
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

// Remembers what this check saw and waits for the day's chat to answer it.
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
const todaysTurn = async (dependencies: HeartbeatDependencies, chat: string) => {
  try {
    return await dependencies.readTurn(chat);
  } catch (error) {
    if (error instanceof RequestError && error.code === 'not-found') return undefined;

    throw error;
  }
};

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
      // The heartbeat records a failed handoff without losing the remaining feedback.
      logger.warn('Heartbeat feedback could not reach {key}: {error}', { key, error });

      return 'failed' as const;
    });
};

/**
 * Hands feedback that's new since the last check to the conversation that owns it, one message
 * per conversation. One it couldn't reach says so in the news instead; one waiting on the owner
 * isn't news yet, so it comes again once that conversation runs.
 */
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

  // Switching the heartbeat or its fixes off while this one collected starts no fixes.
  if ((await read(task))?.revision !== input.revision) return retire(task);

  const signals = await handOff(task, { at, signals: collected.signals, seen: state.seen });

  const decision = decide(signals, state, {
    now,
    quietMinutes: settings.quietMinutes,
    unread: collected.unread,
    force,
  });

  if (decision.action !== 'ask')
    return finish(task, {
      memory: { seen: decision.seen, held: decision.held },
      beat: {
        at: iso(now),
        outcome: decision.action === 'hold' ? 'held' : 'nothing',
        ...(decision.held.length ? { noticed: decision.held.map((signal) => signal.text) } : {}),
      },
    });

  const { seen, news } = decision;
  const known = state.days[localDay(now, settings.timeZone)];
  const turn = known ? await todaysTurn(dependencies, known) : undefined;

  // A check that would queue behind another turn waits for the next one, so it reads its own answer.
  if (turn?.status === 'running') return holdNews(task, { at: now, seen, news });

  const claim = randomUUID();

  // Only the first invocation asks; one after a restart can't tell what was asked, so it holds.
  if ((await runtime.memo(`ask:${at}`, claim, context)) !== claim)
    return holdNews(task, { at: now, seen, news, error: 'Visor restarted during the check.' });

  // Saving or Check now while this one collected hands the check to the task that replaced it.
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
  if ((await runtime.memo(`send:${checkpoint.at}`, claim, context)) !== claim)
    return {
      outcome: 'failed',
      error: 'Visor restarted while sending this, so Discord may not have it.',
    };

  return dependencies
    .send(checkpoint.chat, reply)
    .then(() => ({ outcome: 'sent' as const }))
    .catch((error: unknown) => ({ outcome: 'failed' as const, error: errorText(error) }));
};

/**
 * Waits for the day's chat to answer the check, then sends its message unless it chose quiet. A
 * turn that can't be read for a moment is waited on too. Settings saved meanwhile don't stop the
 * answer, since the news is already marked seen; switching the heartbeat off does.
 */
const deliver = async (task: Check, checkpoint: Reply) => {
  const { dependencies, runtime, context, input } = task;

  const turn = await dependencies
    .readTurn(checkpoint.chat)
    .catch(
      () =>
        /* An unreadable turn stays pending until the heartbeat's delivery deadline. */ undefined,
    );

  const waiting = !turn || !turnFinished(turn, checkpoint.after);

  // Waits for the chat to settle without committing meanwhile, then looks again shortly.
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

  const result = await outcomeOf(task, { checkpoint, turn });

  return finish(task, {
    memory: {
      ...(result.outcome === 'sent' ? { lastSentAt: runtime.now() } : {}),
      ...(result.outcome === 'failed' ? { held: checkpoint.news } : {}),
    },
    beat: {
      at: iso(checkpoint.at),
      ...result,
      noticed: checkpoint.news.map((signal) => signal.text),
      chat: checkpoint.chat,
    },
  });
};

// Sleeps until the check is due; a check that throws is recorded and the schedule carries on.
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

/**
 * Sleeps until each check is due inside the owner's hours, looks at what changed, and lets the
 * day's chat decide whether it's worth a message. Saving the settings or Check now bumps the
 * revision, which retires this task in favor of a new one.
 */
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
        await deliver({ dependencies, runtime, context, input: task.input }, task.state.checkpoint);
      },
    },
    abort: abortTask,
  });

export type HeartbeatTask = ReturnType<typeof createHeartbeatTask>;
