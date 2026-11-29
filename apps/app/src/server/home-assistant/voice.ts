import { randomUUID } from 'node:crypto';

import { defineDoc } from '@earendil-works/pi-durable';
import { newChatKey } from '@visor/shared/tasks/local-tasks';

import { linkDayChat, localDay, machineTimeZone } from '~/server/chats/day-chats';
import { askOnSurface, failUnsettled, recordReplied } from '~/server/chats/surface-replies';
import { type ChatTurn, turnFinished, turnMessages } from '~/server/chats/turn';
import { pendingQuestion } from '~/server/chats/turn-end';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import type { FeatureContext } from '~/server/runtime/feature-context';

import { spokenQuestion, spokenReply } from './speech';

/** Each day's voice requests share one chat, so "turn them off" knows what "them" is. */
const VoiceDoc = defineDoc<{ days: Record<string, string> }>({
  kind: 'durable.voice',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ days: {} }),
});

/** Home Assistant gives up on an agent after a minute; Visor answers before then. */
const WAIT_MS = 50_000;

const VOICE_ASK = 'voice:';

/**
 * Home Assistant's waits a restart cut off: nothing will speak their replies, so they show in Needs
 * you. Run at startup, before any request arrives.
 */
export const abandonVoiceWaits = (store: Pick<FeatureContext, 'root' | 'context'>) =>
  failUnsettled(store, VOICE_ASK);

const STILL_ON_IT: VoiceReply = {
  speech: "I'm still on it. The answer will be in today's Home Assistant chat.",
  listen: false,
};

const STILL_ON_IT_THERE: VoiceReply = {
  speech: "I'm still on it. The answer will be in that chat.",
  listen: false,
};

/** How long after the frame starts a satellite listening its request still goes to the frame's chat. */
const FOLLOW_MS = 60_000;

export type VoiceRequest = { text: string };

/** `listen` keeps the microphone open for the answer to a question, without the wake word. */
type VoiceReply = { speech: string; listen: boolean };

/** A request as the chat shows it, and what the model reads after it, like when it was asked. */
export type HeardRequest = { text: string; asides: string[] };

export type VoiceOptions = FeatureContext & {
  startChat: (key: string, request: HeardRequest, day: string) => Promise<unknown>;
  /** `steer` reaches a chat mid-turn, for a request the frame sent to a chat of its own. */
  message: (
    chat: string,
    request: HeardRequest,
    requestId: string,
    mode?: 'followUp' | 'steer',
  ) => Promise<unknown>;
  readTurn: (chat: string) => Promise<ChatTurn>;
  now?: () => number;
  timeZone?: string;
  waitMs?: number;
  onExchange?: (exchange: { heard: string; reply?: string }) => void;
};

/**
 * A request with when it was asked, "Friday, November 13, 2026, 1:42 AM", since the model has no
 * clock: without it, "what time is it" or "remind me tomorrow" starts with a command to find out.
 */
const withAskedTime = (text: string, at: number, timeZone: string): HeardRequest => {
  const date = new Date(at).toLocaleDateString('en-US', {
    timeZone,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  const time = new Date(at)
    .toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit' })
    .replace(/\s/g, ' ');

  return { text, asides: [`(Asked ${date}, ${time}.)`] };
};

const linkDay = (options: Pick<VoiceOptions, 'root' | 'context'>, day: string, chat: string) =>
  options.root().commit(async (tx) => {
    linkDayChat((await tx.doc(VoiceDoc, options.root().id)).days, day, chat);
  }, options.context);

const voiceReply = (turn: ChatTurn, after: string | undefined): VoiceReply => {
  const question = pendingQuestion(turn.messages);
  const speech = spokenReply(turnMessages(turn, after));

  if (question)
    return { speech: [speech, spokenQuestion(question)].join(' ').trim(), listen: true };

  // A reply that asks something waits for the answer, as Home Assistant's own agents do. The Voice
  // PE cancels its own speaker's echo, so its question doesn't come back in as a request.
  return { speech: speech || 'Done.', listen: speech.trimEnd().endsWith('?') };
};

type ReplyWait = Pick<VoiceOptions, 'harness' | 'readTurn' | 'waitMs'> & {
  now: () => number;
};

const waitForReply = async (
  { harness, readTurn, waitMs = WAIT_MS, now }: ReplyWait,
  chat: string,
  after: string | undefined,
): Promise<VoiceReply | undefined> => {
  const deadline = now() + waitMs;
  let changed = Promise.withResolvers<void>();
  let expired = false;

  // Subscribe before reading so a reply committed during the read cannot be missed.
  const observation = harness().observeCommits({
    advance: ({ changes }) => {
      if (changes.length) changed.resolve();
    },
    end: () => {},
  });

  const timer = setTimeout(() => {
    expired = true;
    changed.resolve();
  }, waitMs);

  try {
    let turn = await readTurn(chat);

    while (!turnFinished(turn, after)) {
      if (expired || now() >= deadline) return undefined;

      await changed.promise;
      changed = Promise.withResolvers<void>();
      turn = await readTurn(chat);
    }

    return voiceReply(turn, after);
  } finally {
    clearTimeout(timer);
    observation.detach();
  }
};

type SentVoice = { chat: string; after: string | undefined; followed: boolean };

const readDayChat = async (
  options: Pick<VoiceOptions, 'harness' | 'root' | 'context'>,
  day: string,
) => (await options.harness().snapshot(VoiceDoc, options.root().id, options.context))?.days[day];

const sendToFollowedChat = async (
  options: VoiceOptions,
  chat: string,
  request: HeardRequest,
  asked: string,
): Promise<SentVoice | undefined> => {
  const turn = await options.readTurn(chat).catch(() => undefined);

  if (!turn) return undefined;

  await askOnSurface(options, chat, asked, () => options.message(chat, request, asked, 'steer'));

  return { chat, after: turn.messages.at(-1)?.id, followed: true };
};

// A chat removed in the app can't be read anymore, so the day starts a new one.
const sendToDayChat = async (
  options: VoiceOptions,
  day: string,
  request: HeardRequest,
  asked: string,
): Promise<SentVoice> => {
  const known = await readDayChat(options, day);
  const turn = known ? await options.readTurn(known).catch(() => undefined) : undefined;

  if (known && turn) {
    await askOnSurface(options, known, asked, () => options.message(known, request, asked));

    return { chat: known, after: turn.messages.at(-1)?.id, followed: false };
  }

  const chat = newChatKey();

  await linkDay(options, day, chat);
  await askOnSurface(options, chat, asked, () => options.startChat(chat, request, day));

  return { chat, after: undefined, followed: false };
};

const awaitVoiceReply = async (
  options: VoiceOptions,
  now: () => number,
  { chat, after, followed }: SentVoice,
  asked: string,
) => {
  const reply = await waitForReply({ ...options, now }, chat, after).catch(
    async (error: unknown) => {
      await recordReplied(options, chat, asked, undefined);

      throw error;
    },
  );

  await recordReplied(options, chat, asked, reply && new Date(now()).toISOString());

  return reply ?? (followed ? STILL_ON_IT_THERE : STILL_ON_IT);
};

const createFollowLease = (now: () => number) => {
  let following: { chat: string; until: number } | undefined;

  const set = (chat: string) => {
    following = { chat, until: now() + FOLLOW_MS };
  };

  return {
    set,
    take: () => {
      const chat = following && following.until > now() ? following.chat : undefined;

      following = undefined;

      return chat;
    },
    follow: (chat: string) => {
      set(chat);

      return () => {
        if (following?.chat === chat) following = undefined;
      };
    },
  };
};

export const createVoice = (options: VoiceOptions) => {
  const now = options.now ?? Date.now;
  const followLease = createFollowLease(now);
  // Requests take turns reaching the day's chat, so two at once don't start two chats.
  let sending: Promise<unknown> = Promise.resolve();

  const send = async (heard: string, asked: string) => {
    const request = withAskedTime(heard, now(), options.timeZone ?? machineTimeZone());
    const followedChat = followLease.take();

    if (followedChat) {
      const followed = await sendToFollowedChat(options, followedChat, request, asked);

      if (followed) return followed;
    }

    return sendToDayChat(options, localDay(now(), options.timeZone), request, asked);
  };

  const ask = async ({ text }: VoiceRequest) => {
    options.onExchange?.({ heard: text });

    const asked = `${VOICE_ASK}${randomUUID()}`;
    const sent = sending.then(() => send(text, asked));

    sending = sent.catch(() => {
      // The caller receives the failure; later voice requests must still run.
    });

    const dispatched = await sent;
    const answer = await awaitVoiceReply(options, now, dispatched, asked);

    if (dispatched.followed && answer.listen) followLease.set(dispatched.chat);

    options.onExchange?.({ heard: text, reply: answer.speech });

    return answer;
  };

  return {
    ask,
    follow: followLease.follow,
    today: () => readDayChat(options, localDay(now())),
  };
};

export type Voice = ReturnType<typeof createVoice>;
