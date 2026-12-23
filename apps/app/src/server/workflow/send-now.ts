import type { Context } from '@earendil-works/chord/context';
import { defineExtension, defineTask, InboxDoc, LiveDoc } from '@earendil-works/pi-durable';
import type {
  Conversation,
  Harness,
  InboxItem,
  TaskId,
  UserInput,
} from '@earendil-works/pi-durable';
import { SEND_ENTRY, SendEntrySchema } from '@visor/shared/composer/send-notes';
import type { SendEntryData } from '@visor/shared/composer/send-notes';
import { RequestError } from '@visor/shared/responses';

import { abortTask, startBackgroundTask } from '~/server/runtime/harness';

import { isOwnerMessage, releaseHoldTo, requireItem, textBlocks, userText } from './documents';
import { moveWords } from './owners-word';

type InterruptInput = {
  content: UserInput;
  run?: TaskId;
  requestId: string;
  entry?: { kind: string; data: SendEntryData };
};

const combinedContent = (contents: UserInput[]): UserInput =>
  contents.every((value) => typeof value === 'string')
    ? contents.join('\n\n')
    : contents.flatMap((value, index) => [
        ...(index ? [{ type: 'text' as const, text: '\n\n' }] : []),
        ...(typeof value === 'string' ? textBlocks(value) : value),
      ]);

const combinedEntry = (messages: Exclude<InboxItem, { mode: 'write' }>[]) => ({
  kind: SEND_ENTRY,
  data: {
    messages: messages.flatMap((message) => {
      const parsed =
        message.entry?.kind === SEND_ENTRY
          ? SendEntrySchema.safeParse(message.entry.data)
          : undefined;

      return parsed?.success ? parsed.data.messages : [{ text: userText(message.content) }];
    }),
  },
});

// The message and cancellation target survive a restart between stopping and sending.
const createInterruptTask = (harness: () => Harness) =>
  defineTask<InterruptInput, { phase: 'interrupt' } | { phase: 'send' }, null>({
    name: 'durable.send-now',
    version: 1,
    initial: () => ({ phase: 'interrupt' }),
    phases: {
      interrupt: async (task, runtime, context) => {
        if (task.input.run) {
          await harness().abortTask(task.input.run, context);
          await runtime.waitForTask(task.input.run, context);
        }

        await runtime.commit(() => ({ status: 'running', checkpoint: { phase: 'send' } }), context);
      },
      send: async (task, runtime, context) => {
        const conversation = await runtime.conversation(runtime.conversationId, context);

        if (!conversation) throw new Error('The conversation is missing.');

        await conversation.submit(
          {
            type: 'input',
            content: task.input.content,
            requestId: task.input.requestId,
            whenBusy: 'steer',
            ...(task.input.entry ? { entry: task.input.entry } : {}),
          },
          context,
        );
        await runtime.commit(
          () => ({ status: 'terminal', outcome: { status: 'completed', result: null } }),
          context,
        );
      },
    },
    abort: abortTask,
  });

const waitForDelivery = async (harness: Harness, task: TaskId, context: Context) => {
  const settled = await harness.waitForTask(task, context);

  if (settled.state.outcome.status !== 'completed') {
    throw new RequestError(
      'unavailable',
      'The interruption did not finish. Check the conversation before sending again.',
    );
  }
};

type InterruptTask = ReturnType<typeof createInterruptTask>;

const sendNow = async (
  harness: Harness,
  interrupt: InterruptTask,
  conversation: Conversation,
  ids: string[],
  context: Context,
) => {
  const task = await conversation.commit(async (tx) => {
    // oxlint-disable-next-line react-doctor/async-parallel -- Transaction reads share one SQLite connection.
    const inbox = await tx.doc(InboxDoc, conversation.id);
    const live = await tx.doc(LiveDoc, conversation.id);
    const stored = await requireItem(tx, conversation.id);
    const selected = new Set(ids);

    const messages = inbox.items
      .filter(isOwnerMessage)
      .filter((item) => selected.has(String(item.id)));

    const first = messages[0];
    const last = messages.at(-1);

    if (!first || !last || messages.length !== selected.size) {
      throw new RequestError('stale', 'Visor has already read that message.');
    }

    const requestId = `send-now:${first.id}:${last.id}`;
    const contents = messages.map((message) => message.content);

    const content = combinedContent(contents);

    const entry = combinedEntry(messages);

    await releaseHoldTo(tx, stored, {
      withdrawn: messages.map((message) => message.id),
      requestId,
    });

    await moveWords(tx, stored, messages, requestId);

    const taskId = await startBackgroundTask(tx, interrupt, {
      content,
      ...(live.run ? { run: live.run.taskId } : {}),
      requestId,
      entry,
    });

    inbox.items = inbox.items.filter((item) => !selected.has(String(item.id)));

    for (const message of messages) {
      tx.settleSubmission(message.id, { status: 'unanswered', reason: 'withdrawn' });
    }

    return taskId;
  }, context);

  await waitForDelivery(harness, task, context);
};

/**
 * Sends queued messages now, through a task the tool registry installs with the rest; the Harness
 * it interrupts opens after that.
 */
export const createSendNow = (harness: () => Harness) => {
  const interrupt = createInterruptTask(harness);

  return {
    extension: defineExtension({ name: 'durable.send-now', tasks: [interrupt] }),
    send: (conversation: Conversation, ids: string[], context: Context) =>
      sendNow(harness(), interrupt, conversation, ids, context),
  };
};

export type SendNow = ReturnType<typeof createSendNow>;
