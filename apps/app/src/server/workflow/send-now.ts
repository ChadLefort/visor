import type { Context } from '@earendil-works/chord/context';
import {
  type Conversation,
  defineExtension,
  defineTask,
  type Harness,
  InboxDoc,
  type InboxItem,
  LiveDoc,
  type TaskId,
  type UserInput,
} from '@earendil-works/pi-durable';
import { WorkflowControlError } from '@visor/shared/responses';
import {
  readSendMessage,
  SEND_ENTRY,
  type SendEntryData,
  SendEntrySchema,
} from '@visor/shared/send-notes';

import { abortTask, startBackgroundTask } from '@/server/runtime/harness';

import { isOwnerMessage, releaseHoldTo, requireItem, userText } from './documents';

type InterruptInput = {
  content: UserInput;
  run?: TaskId;
  requestId: string;
  entry?: { kind: string; data: SendEntryData };
};

// Anthropic refuses an empty text block, so a message with no words adds none.
const combinedContent = (contents: UserInput[]): UserInput =>
  contents.every((value) => typeof value === 'string')
    ? contents.join('\n\n')
    : contents.flatMap((value, index) => [
        ...(index ? [{ type: 'text' as const, text: '\n\n' }] : []),
        ...(typeof value !== 'string'
          ? value
          : value.trim()
            ? [{ type: 'text' as const, text: value }]
            : []),
      ]);

const combinedEntry = (messages: Exclude<InboxItem, { mode: 'write' }>[]) => ({
  kind: SEND_ENTRY,
  data: {
    messages: messages.flatMap((message) => {
      const parsed =
        message.entry?.kind === SEND_ENTRY
          ? SendEntrySchema.safeParse(message.entry.data)
          : undefined;

      if (parsed?.success) return parsed.data.messages;

      return [readSendMessage(userText(message.content))];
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

  if (settled.state.outcome.status !== 'completed')
    throw new WorkflowControlError(
      'unavailable',
      'The interruption did not finish. Check the conversation before sending again.',
    );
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

    if (!messages.length || messages.length !== selected.size)
      throw new WorkflowControlError('stale', 'Visor has already read that message.');

    const requestId = `send-now:${messages[0]!.id}:${messages.at(-1)!.id}`;
    const contents = messages.map((message) => message.content);

    // One submission makes every selected message available before the model starts replying.
    const content = combinedContent(contents);

    const entry = combinedEntry(messages);

    await releaseHoldTo(tx, stored, {
      withdrawn: messages.map((message) => message.id),
      requestId,
    });

    const taskId = await startBackgroundTask(tx, interrupt, {
      content,
      ...(live.run ? { run: live.run.taskId } : {}),
      requestId,
      entry,
    });

    inbox.items = inbox.items.filter((item) => !selected.has(String(item.id)));

    for (const message of messages)
      tx.settleSubmission(message.id, { status: 'unanswered', reason: 'withdrawn' });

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
