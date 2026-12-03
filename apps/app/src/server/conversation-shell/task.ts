import type { Context } from '@earendil-works/chord/context';
import { OutputBuffer, Progress } from '@earendil-works/chord/output';
import { defineTask } from '@earendil-works/pi-durable';
import type { ConversationId, Harness, TaskRuntime } from '@earendil-works/pi-durable';
import type { BashExecution } from '@earendil-works/pi-durable/tools';
import type { ShellCommand } from '@visor/shared/terminal/shell-command';

import { abortTask } from '~/server/runtime/harness';
import type { ShellPreparationApi } from '~/server/sandbox/tools';

import { SHELL_CONTEXT_ENTRY, ShellCommandDoc } from './documents';

// The bash tool's default retained tail.
const LIMITS = { maxBytes: 50 * 1024, maxLines: 2000, retain: 'tail' } as const;

type Prepare = (
  execution: BashExecution,
  api: ShellPreparationApi,
  context: Context,
) => Promise<void>;

const contextText = (command: ShellCommand) =>
  [
    'The owner ran this shell command:',
    command.command,
    `Output${command.truncated ? ' (earlier output truncated)' : ''}:`,
    command.output,
    `Status: ${command.status}. Exit code: ${command.exitCode ?? 'unavailable'}. Duration: ${command.durationMs} ms.`,
  ].join('\n');

const share = async (
  harness: () => Harness,
  id: ConversationId,
  command: ShellCommand,
  context: Context,
) => {
  if (!command.shared) return;

  const conversation = await harness().conversation(id, context);

  await conversation?.submit(
    {
      type: 'write',
      requestId: `shell-context:${command.requestId}`,
      entry: {
        kind: SHELL_CONTEXT_ENTRY,
        model: [{ role: 'user', content: contextText(command), timestamp: Date.now() }],
      },
    },
    context,
  );
};

type ShellRuntime = TaskRuntime<{ requestId: string }, { phase: 'run' }, string, object>;

type CommandExecution = {
  command: ShellCommand;
  prepare: Prepare;
  output: OutputBuffer;
  progress: Progress;
};

const executeCommand = async (
  runtime: ShellRuntime,
  context: Context,
  { command, prepare, output, progress }: CommandExecution,
) => {
  let exitCode: number | null = null;
  let status: ShellCommand['status'] = 'done';

  output.push(command.output);

  try {
    if (await runtime.memo('executed', context)) {
      throw new Error('Command interrupted. It was not run again.');
    }

    await runtime.memo('executed', true, context);

    const env = await runtime.env(context);

    if (!env) throw new Error('This conversation has no shell environment.');

    const execution = { command: command.command, cwd: env.cwd, env: {}, inheritEnv: true };

    await prepare(execution, runtime, context);

    const result = await env.exec(
      execution.command,
      {
        cwd: execution.cwd,
        env: execution.env,
        inheritEnv: execution.inheritEnv,
        onOutput: (text, _context, info) => {
          output.push(text, info.skipped);
          progress.mark();
        },
        spill: { afterBytes: LIMITS.maxBytes, afterLines: LIMITS.maxLines },
        window: { ...LIMITS, minIntervalMs: 80, bytesPerSecond: 100 * 1024 },
      },
      context,
    );

    if (!result.ok) throw result.error;

    exitCode = result.value.exitCode;
  } catch (error) {
    if (runtime.signal.aborted) {
      await progress.stop();
      throw error;
    }

    output.push(`\n${error instanceof Error ? error.message : 'Command failed.'}`);
    status = 'failed';
  }

  return { status, exitCode };
};

const runCommand = async (
  requestId: string,
  runtime: ShellRuntime,
  context: Context,
  harness: () => Harness,
  prepare: Prepare,
) => {
  const id = runtime.conversationId;
  const key = requestId;
  const command = await runtime.snapshot(ShellCommandDoc, id, key, context);

  if (!command) throw new Error('Shell command not found.');

  const output = new OutputBuffer(LIMITS);

  const update = () => {
    const retained = output.snapshot();

    return {
      output: retained.text,
      truncated: command.truncated || retained.droppedBytes > 0 || retained.droppedLines > 0,
      durationMs: Math.max(0, runtime.now() - command.startedAt),
    };
  };

  const progress = new Progress(
    async () => {
      const value = update();

      await runtime.commit(async (tx) => {
        Object.assign(await tx.doc(ShellCommandDoc, id, key, command), value);
      }, context);

      return value.output.length;
    },
    (error) => {
      if (!runtime.signal.aborted) runtime.report(error);
    },
    80,
    runtime,
  );

  const result = await executeCommand(runtime, context, { command, prepare, output, progress });

  output.end();

  await progress.stop();

  const finished = { ...command, ...update(), ...result };

  await share(harness, id, finished, context);
  await runtime.commit(async (tx) => {
    Object.assign(await tx.doc(ShellCommandDoc, id, key, command), finished);

    return { status: 'terminal', outcome: { status: 'completed', result: result.status } };
  }, context);
};

export const createShellTask = (harness: () => Harness, prepare: Prepare) =>
  defineTask<{ requestId: string }, { phase: 'run' }, string>({
    name: 'durable.owner-shell',
    version: 1,
    initial: () => ({ phase: 'run' }),
    phases: {
      run: (task, runtime, context) =>
        runCommand(task.input.requestId, runtime, context, harness, prepare),
    },
    abort: async (task, runtime, context) => {
      const command = await runtime.snapshot(
        ShellCommandDoc,
        runtime.conversationId,
        task.input.requestId,
        context,
      );

      if (command) {
        const stopped = {
          ...command,
          status: 'stopped' as const,
          durationMs: Math.max(0, runtime.now() - command.startedAt),
        };

        await share(harness, runtime.conversationId, stopped, context);
        await runtime.commit(async (tx) => {
          Object.assign(
            await tx.doc(ShellCommandDoc, runtime.conversationId, task.input.requestId, command),
            stopped,
          );

          return { status: 'terminal', outcome: { status: 'aborted' } };
        }, context);

        return;
      }

      await abortTask(task, runtime, context);
    },
  });

export type ShellTask = ReturnType<typeof createShellTask>;
