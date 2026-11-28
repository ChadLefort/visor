import type { Context } from '@earendil-works/chord/context';
import { defineTask, type TaskRuntime } from '@earendil-works/pi-durable';
import { CHAT_ID } from '@visor/shared/tasks/local-tasks';

import type { IdleChatWait } from '~/server/chats/read-turn';
import { type ChatTurn, turnFinished, turnMessages } from '~/server/chats/turn';
import { pendingQuestion } from '~/server/chats/turn-end';
import { abortTask } from '~/server/runtime/harness';
import type { Spoken } from '~/server/speech/speech';

import { buttonLabel, chunks, questionText, replyImages, replyText, voiceNotes } from './format';
import type { DiscordButton, DiscordGateway } from './gateway';

const POLL_MS = 1500;

/** How long a finished reply waits for Discord to reconnect before it's dropped. */
const RECONNECT_WAIT_MS = 10 * 60_000;

/** How often it looks for Discord meanwhile; each look is a commit, which wakes open streams. */
const RECONNECT_POLL_MS = 5000;

/** Discord shows "typing" for about ten seconds per call. */
const TYPING_MS = 8000;

export type DiscordReplyInput = {
  chat: string;
  /** Where the reply goes. A cron's has none until Discord is up to open its DM or thread. */
  channel?: string;
  home?: DiscordHome;
  /** The chat's last message before this turn, so only the turn's reply is posted. */
  after?: string;
  /** The Discord message that started the turn, which shows 👀 until the reply is posted. */
  source?: { channel: string; message: string };
  /** The turn started as a voice message, so the reply is spoken too. */
  voice?: boolean;
  /** The owner's message or button press this replies to, so Needs you knows whether it went out. */
  asked?: string;
};

/** A cron run's reply: the owner's DM, or a thread named for it in the home channel. */
export type DiscordHome = { title: string; dm: boolean };

/** Buttons name the chat, the question and the option, so a press answers the right question. */
export const ANSWER_BUTTON = new RegExp(
  `^pi-answer:(${CHAT_ID.source.slice(1, -1)}):([0-9a-z]+):(\\d)$`,
);

/** A short tag for a question, since Discord caps button ids at 100 characters. */
export const questionTag = (id: string) => Bun.hash(id).toString(36);

type ReplyDependencies = {
  gateway: () => DiscordGateway | undefined;
  readTurn: (chat: string) => Promise<ChatTurn>;
  waitForIdle: IdleChatWait;
  /** Opens a cron reply's channel and links it to the chat. */
  openHome: (chat: string, home: DiscordHome) => Promise<string | undefined>;
  /** Visor's voice reading a reply, or nothing when speech isn't set up. */
  speak: (markdown: string) => Promise<Spoken | undefined>;
  /** Whether the reply to the owner's `asked` went out, `sent` when it did. */
  replied: (chat: string, asked: string, sent: string | undefined) => Promise<unknown>;
};

/** One Discord message of a reply: a piece of text, or words for Visor to speak. */
type Part = { text: string; files?: string[]; buttons?: DiscordButton[] } | { voice: string };

// The text, then Visor's voice notes, then the question's buttons. It's worked out once the turn
// ends, so a restart posts the same reply even after the chat moves on.
const replyParts = ({ chat, after, voice }: DiscordReplyInput, turn: ChatTurn): Part[] => {
  const messages = turnMessages(turn, after);
  const question = pendingQuestion(turn.messages);
  const files = replyImages(messages);
  const text = replyText(messages) || (question || files.length ? '' : 'Done.');
  const pieces = chunks(text);

  // Pictures go with the last piece of text, or on their own when there's none.
  const parts: Part[] = pieces.map((piece, index) =>
    index === pieces.length - 1 && files.length ? { text: piece, files } : { text: piece },
  );

  if (!pieces.length && files.length) parts.push({ text: '', files });

  parts.push(...voiceNotes(messages).map((words) => ({ voice: words })));

  // A voice note answers a voice note; the text above stays the full reply.
  if (voice && text) parts.push({ voice: text });

  if (!question) return parts;

  const asked = chunks(questionText(question));

  const buttons = question.options.map((option, index) => ({
    id: `pi-answer:${chat}:${questionTag(question.id)}:${index}`,
    label: buttonLabel(index, option.label),
  }));

  // A long question goes out in pieces, with its buttons under the last one.
  return [
    ...parts,
    ...asked.map((piece, index) =>
      index === asked.length - 1 ? { text: piece, buttons } : { text: piece },
    ),
  ];
};

// A voice note that fails to go out doesn't hold back the rest.
const postPart = async (
  discord: DiscordGateway,
  speak: ReplyDependencies['speak'],
  channel: string,
  part: Part,
) => {
  if ('text' in part) return discord.send(channel, part.text, part.buttons ?? [], part.files ?? []);

  const note = await speak(part.voice).catch(
    () =>
      /* Text delivery remains authoritative when optional speech generation fails. */ undefined,
  );

  if (note)
    await discord.sendVoice(channel, note).catch(() => {
      /* A failed optional voice note must not block the rest of the reply. */
    });
};

// 👀 turns into ✅ once the reply is out, or ⚠️ when it couldn't be posted.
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

  if (channel)
    await discord?.typing(channel).catch(() => {
      /* A typing indicator is optional and will be refreshed on the next turn. */
    });

  return now;
};

/** When typing was last shown. */
type ReplyWait = { phase: 'wait'; typed?: number };

/** The reply's parts and how many went out, so a restart resumes after the last one. */
type ReplyPost = { phase: 'post'; parts: Part[]; posted: number; giveUp: number; channel?: string };

type Runtime = TaskRuntime<DiscordReplyInput, ReplyWait | ReplyPost, string, object>;

// The reply is out, or it couldn't be posted; the source shows which, and so does Needs you.
const finish = async (
  {
    discord,
    replied,
  }: { discord: DiscordGateway | undefined; replied: ReplyDependencies['replied'] },
  { chat, source, asked }: DiscordReplyInput,
  progress: ReplyPost,
  runtime: Runtime,
  context: Context,
  error = 'Discord did not reconnect in time.',
) => {
  const done = progress.posted >= progress.parts.length;

  if (discord) await settleSource(discord, source, done ? '✅' : '⚠️');

  if (asked) await replied(chat, asked, done ? new Date(runtime.now()).toISOString() : undefined);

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

// Posts the next part, keeping how far the reply got after each one.
const postNext = async (
  { gateway, openHome, speak, replied }: ReplyDependencies,
  input: DiscordReplyInput,
  progress: ReplyPost,
  runtime: Runtime,
  context: Context,
) => {
  const { chat, home } = input;
  const part = progress.parts[progress.posted];
  const discord = gateway();

  if (!part || runtime.now() >= progress.giveUp)
    return finish({ discord, replied }, input, progress, runtime, context);

  // Discord may be reconnecting, as after saving Settings, so the reply waits for it.
  if (!discord) return runtime.sleepUntil(runtime.now() + RECONNECT_POLL_MS, progress, context);

  let channel = progress.channel ?? input.channel;

  try {
    channel ??= home && (await openHome(chat, home));

    if (!channel) throw new Error('Discord could not open the reply’s channel.');

    await postPart(discord, speak, channel, part);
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

// Waits for the chat's turn to finish, then posts its reply a part at a time where the message
// came from. A failed part ends the reply, and a restart resumes after the last part that went out.
export const createDiscordReplyTask = (dependencies: ReplyDependencies) =>
  defineTask<DiscordReplyInput, ReplyWait | ReplyPost, string>({
    name: 'durable.discord-reply',
    version: 1,
    initial: () => ({ phase: 'wait' }),
    phases: {
      wait: async (task, runtime, context) => {
        const { chat, channel, after } = task.input;
        let turn = await dependencies.readTurn(chat);

        // Visor is still working: show it typing, and wait for it to settle without committing
        // meanwhile, until typing has to show again. One that settled without finishing its turn
        // is looked at again shortly.
        if (!turnFinished(turn, after)) {
          const typed = await keepTyping(
            dependencies.gateway(),
            channel,
            runtime.now(),
            task.state.checkpoint.typed,
          );

          const idle = await dependencies.waitForIdle(chat, TYPING_MS, context);

          turn = await dependencies.readTurn(chat);

          if (!turnFinished(turn, after))
            return runtime.sleepUntil(
              runtime.now() + (idle ? POLL_MS : 0),
              { phase: 'wait', typed },
              context,
            );
        }

        await runtime.commit(
          () => ({
            status: 'running',
            checkpoint: {
              phase: 'post',
              parts: replyParts(task.input, turn),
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
