import type { Context } from '@earendil-works/chord/context';
import type { Conversation, Harness, TaskId } from '@earendil-works/pi-durable';
import type { ShellCommand, ShellCommandInput } from '@visor/shared/terminal/shell-command';

import { durableId } from '~/server/runtime/durable-ids';
import { startBackgroundTask } from '~/server/runtime/harness';

import { SHELL_ENTRY, ShellCommandDoc } from './documents';
import type { ShellTask } from './task';

export const createShellActions = ({
  harness,
  conversationFor,
  task,
  context,
}: {
  harness: Harness;
  conversationFor: (key: string) => Promise<Conversation>;
  task: ShellTask;
  context: Context;
}) => ({
  runShell: async (key: string, input: ShellCommandInput) => {
    const conversation = await conversationFor(key);

    await conversation.commit(async (tx) => {
      const command: ShellCommand = {
        ...input,
        output: '',
        truncated: false,
        status: 'running',
        exitCode: null,
        startedAt: Date.now(),
        durationMs: 0,
      };

      const stored = await tx.doc(ShellCommandDoc, conversation.id, input.requestId, command);

      if (stored.task) return;

      stored.task = String(
        await startBackgroundTask(
          tx,
          task,
          { requestId: input.requestId },
          { abandonOnRestart: true },
        ),
      );
      await tx.appendEntry(conversation.id, { kind: SHELL_ENTRY, data: command });
    }, context);
  },
  stopShell: async (key: string, requestId: string) => {
    const conversation = await conversationFor(key);
    const command = await harness.snapshot(ShellCommandDoc, conversation.id, requestId, context);

    if (command?.task) await harness.abortTask(durableId<TaskId>(Number(command.task)), context);
  },
});
