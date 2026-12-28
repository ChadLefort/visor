import type { Context } from '@earendil-works/chord/context';
import { defineTask } from '@earendil-works/pi-durable';
import type { TaskRuntime } from '@earendil-works/pi-durable';
import { turnFinished, turnMessages } from '@visor/shared/chats/turn';
import { RequestError } from '@visor/shared/responses';
import { CHAT_ID } from '@visor/shared/tasks/local-tasks';

import type { IdleChatWait } from '~/server/chats/read-turn';
import type { ChatTurn } from '~/server/chats/turn';
import { pendingQuestion } from '~/server/chats/turn-end';
import type { FileReach } from '~/server/files/confinement';
import { abortTask } from '~/server/runtime/harness';
import type { Spoken } from '~/server/speech/speech';

import { buttonLabel, chunks, questionText, replyImages, replyText, voiceNotes } from './format';
import type { DiscordButton, DiscordGateway } from './gateway';

const POLL_MS = 1500;

const RECONNECT_WAIT_MS = 10 * 60_000;

const RECONNECT_POLL_MS = 5000;

const TYPING_MS = 8000;

export type DiscordReplyInput = {
  chat: string;
  channel?: string;
  home?: DiscordHome;
  after?: string;
  source?: { channel: string; message: string };
  voice?: boolean;
  asked?: string;
};

export type DiscordHome = { title: string; dm: boolean };

export const ANSWER_BUTTON = new RegExp(
  `^pi-answer:(${CHAT_ID.source.slice(1, -1)}):([0-9a-z]+):(\\d)$`,
);

/** A short tag for a question, since Discord caps button ids at 100 characters. */
export const questionTag = (id: string) => Bun.hash(id).toString(36);

type ReplyDependencies = {
  gateway: () => DiscordGateway | undefined;
  readTurn: (chat: string) => Promise<ChatTurn>;
  waitForIdle: IdleChatWait;
  openHome: (chat: string, home: DiscordHome) => Promise<string | undefined>;
  speak: (markdown: string) => Promise<Spoken | undefined>;
  replied: (chat: string, asked: string, sent: string | undefined) => Promise<unknown>;
  reach: (chat: string) => Promise<FileReach>;
};

type Part = { text: string; files?: string[]; buttons?: DiscordButton[] } | { voice: string };

const replyParts = ({ chat, after, voice }: DiscordReplyInput, turn: ChatTurn): Part[] => {
  const messages = turnMessages(turn, after);
  const question = pendingQuestion(turn.messages);
  const files = replyImages(messages);
  const text = replyText(messages) || (question || files.length ? '' : 'Done.');
  const pieces = chunks(text);

  const parts: Part[] = pieces.map((piece, index) =>
    index === pieces.length - 1 && files.length ? { text: piece, files } : { text: piece },
  );

  if (!pieces.length && files.length) parts.push({ text: '', files });

  parts.push(...voiceNotes(messages).map((words) => ({ voice: words })));

  if (voice && text) parts.push({ voice: text });

  if (!question) return parts;

  const asked = chunks(questionText(question));

  const buttons = question.options.map((option, index) => ({
    id: `pi-answer:${chat}:${questionTag(question.id)}:${index}`,
    label: buttonLabel(index, option.label),
  }));

  return [
    ...parts,
    ...asked.map((piece, index) =>
      index === asked.length - 1 ? { text: piece, buttons } : { text: piece },
    ),
  ];
};

const postPart = async (
  { speak, reach }: Pick<ReplyDependencies, 'speak' | 'reach'>,
  discord: DiscordGateway,
  { chat, channel }: { chat: string; channel: string },
  part: Part,
) => {
  if ('text' in part) {
    const files = part.files?.length ? { paths: part.files, reach: await reach(chat) } : undefined;

    return discord.send(channel, part.text, part.buttons ?? [], files);
  }

  const note = await speak(part.voice).catch(() => undefined);

  if (note) {
    await discord.sendVoice(channel, note).catch(() => {
      /* A failed optional voice note must not block the rest of the reply. */
    });
  }
};

const settleSource = async (
  discord: DiscordGateway,
  source: DiscordReplyInput['source'],
  emoji: string,
) => {
  if (!source) return;

  await discord.react(source.channel, source.message, '👀', false).catch(() => {
    /* Updating an optional reaction must not change delivery status. */
  });
  await discord.react(source.channel, source.message, emoji, true).catch(() => {
    /* Updating an optional reaction must not change delivery status. */
  });
};

// Discord's "typing" runs out, so it's shown again once it has. Returns when it was last shown.
const keepTyping = async (
  discord: DiscordGateway | undefined,
  channel: string | undefined,
  now: number,
  typed: number | undefined,
) => {
  if (now - (typed ?? 0) < TYPING_MS) return typed;

  if (channel) {
    await discord?.typing(channel).catch(() => {
      /* A typing indicator is optional and will be refreshed on the next turn. */
    });
  }

  return now;
};

type ReplyWait = { phase: 'wait'; typed?: number; giveUp?: number };

type ReplyPost = { phase: 'post'; parts: Part[]; posted: number; giveUp: number; channel?: string };

type Runtime = TaskRuntime<DiscordReplyInput, ReplyWait | ReplyPost, string, object>;

type Settling = { discord: DiscordGateway | undefined; replied: ReplyDependencies['replied'] };

const settle = async (
  { discord, replied }: Settling,
  { chat, source, asked }: DiscordReplyInput,
  sent: string | undefined,
) => {
  if (discord) await settleSource(discord, source, sent ? '✅' : '⚠️');

  if (asked) await replied(chat, asked, sent);
};

const finish = async (
  settling: Settling,
  input: DiscordReplyInput,
  progress: ReplyPost,
  runtime: Runtime,
  context: Context,
  error = 'Discord did not reconnect in time.',
) => {
  const done = progress.posted >= progress.parts.length;

  await settle(settling, input, done ? new Date(runtime.now()).toISOString() : undefined);

  return runtime.commit(
    () =>
      done
        ? { status: 'terminal', outcome: { status: 'completed', result: 'posted' } }
        : {
            status: 'terminal',
            outcome: {
              status: 'failed',
              error: {
                message: error,
                detail: { posted: progress.posted, parts: progress.parts.length },
              },
            },
          },
    context,
  );
};

const postNext = async (
  { gateway, openHome, speak, replied, reach }: ReplyDependencies,
  input: DiscordReplyInput,
  progress: ReplyPost,
  runtime: Runtime,
  context: Context,
) => {
  const { chat, home } = input;
  const part = progress.parts[progress.posted];
  const discord = gateway();

  if (!part || runtime.now() >= progress.giveUp) {
    return finish({ discord, replied }, input, progress, runtime, context);
  }

  if (!discord) return runtime.sleepUntil(runtime.now() + RECONNECT_POLL_MS, progress, context);

  let channel = progress.channel ?? input.channel;

  try {
    channel ??= home && (await openHome(chat, home));

    if (!channel) throw new Error('Discord could not open the reply’s channel.');

    await postPart({ speak, reach }, discord, { chat, channel }, part);
  } catch (error) {
    if (runtime.signal.aborted) throw error;

    const message = error instanceof Error ? error.message : 'Discord delivery failed.';

    return finish({ discord, replied }, input, progress, runtime, context, message);
  }

  await runtime.commit(
    () => ({
      status: 'running',
      checkpoint: { ...progress, channel, posted: progress.posted + 1 },
    }),
    context,
  );
};

const readAgain = async (
  { gateway, replied }: ReplyDependencies,
  input: DiscordReplyInput,
  waiting: ReplyWait,
  error: unknown,
  runtime: Runtime,
  context: Context,
) => {
  if (runtime.signal.aborted) throw error;

  const isGone = error instanceof RequestError && error.code === 'not-found';
  const giveUp = waiting.giveUp ?? runtime.now() + RECONNECT_WAIT_MS;

  if (!isGone && runtime.now() < giveUp) {
    return runtime.sleepUntil(runtime.now() + RECONNECT_POLL_MS, { ...waiting, giveUp }, context);
  }

  await settle({ discord: gateway(), replied }, input, undefined);

  const message = error instanceof Error ? error.message : 'Visor couldn’t read the chat.';

  return runtime.commit(
    () => ({ status: 'terminal', outcome: { status: 'failed', error: { message } } }),
    context,
  );
};

export const createDiscordReplyTask = (dependencies: ReplyDependencies) =>
  defineTask<DiscordReplyInput, ReplyWait | ReplyPost, string>({
    name: 'durable.discord-reply',
    version: 1,
    initial: () => ({ phase: 'wait' }),
    phases: {
      wait: async (task, runtime, context) => {
        const { chat, channel, after } = task.input;

        const read = () =>
          dependencies.readTurn(chat).then(
            (turn) => ({ turn }),
            (error: unknown) => ({ error }),
          );

        const again = (waiting: ReplyWait, error: unknown) =>
          readAgain(dependencies, task.input, waiting, error, runtime, context);

        let found = await read();

        if ('error' in found) return again(task.state.checkpoint, found.error);

        if (!turnFinished(found.turn, after)) {
          const typed = await keepTyping(
            dependencies.gateway(),
            channel,
            runtime.now(),
            task.state.checkpoint.typed,
          );

          const waiting: ReplyWait = { phase: 'wait', typed };
          const idle = await dependencies.waitForIdle(chat, TYPING_MS, context);

          found = await read();

          if ('error' in found) return again(waiting, found.error);

          if (!turnFinished(found.turn, after)) {
            return runtime.sleepUntil(runtime.now() + (idle ? POLL_MS : 0), waiting, context);
          }
        }

        const parts = replyParts(task.input, found.turn);

        await runtime.commit(
          () => ({
            status: 'running',
            checkpoint: {
              phase: 'post',
              parts,
              posted: 0,
              giveUp: runtime.now() + RECONNECT_WAIT_MS,
            },
          }),
          context,
        );
      },
      post: (task, runtime, context) =>
        postNext(dependencies, task.input, task.state.checkpoint, runtime, context),
    },
    abort: abortTask,
  });

export type DiscordReplyTask = ReturnType<typeof createDiscordReplyTask>;
