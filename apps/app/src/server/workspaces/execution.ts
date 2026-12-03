import { realpath } from 'node:fs/promises';
import { basename, isAbsolute, relative } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import type { BashExecution } from '@earendil-works/pi-durable/tools';
import { ManagedRequests } from '@visor/shared/cli/managed-protocol';
import { isMissing } from '@visor/shared/fs-errors';
import { singleQuote } from '@visor/shared/terminal/shell-quote';

import { cliExecutable } from '~/server/cli/executable';
import type { ShellPreparationApi } from '~/server/sandbox/tools';
import { readOwner, WorkspaceDoc } from '~/server/workflow/documents';
import { shellCommandWords } from '~/server/workflow/shell-execution';

const HOST_TOOLS = new Set(['git', 'gh', 'jira']);
const NEUTRAL = new Set(['cd', 'echo', 'printf']);

// git, gh and jira, and Visor's own CLI's managed commands, which reach the container from outside it.
const hostCommand = ([name = '', subcommand]: string[], managed: ReadonlySet<string>) =>
  HOST_TOOLS.has(basename(name)) ||
  (subcommand === 'managed' && (managed.has(name) || managed.has(basename(name))));

const runsOnHost = (command: string, managed: ReadonlySet<string>) => {
  const words = shellCommandWords(command);

  if (!words.some((command) => hostCommand(command, managed))) return false;

  if (
    words.some(
      (command) => !hostCommand(command, managed) && !NEUTRAL.has(basename(command[0] ?? '')),
    )
  ) {
    throw new Error(
      'Run git, gh, jira and managed commands in separate shell calls from container commands, in code mode too.',
    );
  }

  return true;
};

// Bash's prepare runs inside execute, after ToolTask's beforeTool guard has allowed the original.
export const prepareWorkspaceExecution =
  (executable?: string) =>
  async (execution: BashExecution, api: ShellPreparationApi, context: Context) => {
    const owner = await readOwner(api, api.conversationId, context);
    const workspace = await api.snapshot(WorkspaceDoc, owner, context);

    if (workspace?.mode !== 'container' || !workspace.workspace || !workspace.sourceRepo) return;

    const root = await realpath(workspace.workspace).catch((error: unknown) => {
      if (isMissing(error)) return undefined;

      throw error;
    });

    if (!root) return;

    const directory = await realpath(execution.cwd);
    const cwd = relative(root, directory);

    if (cwd === '..' || cwd.startsWith('../') || isAbsolute(cwd)) return;

    // The owner's own visor can have any name, and its managed commands run on the host too.
    const pid = executable ?? cliExecutable();

    if (runsOnHost(execution.command, new Set(['visor', pid]))) return;

    const input = JSON.stringify(
      ManagedRequests.exec.parse({
        workspace: workspace.workspace,
        argv: [
          'sh',
          '-c',
          'if command -v bash >/dev/null 2>&1; then exec bash -lc "$1"; else exec sh -lc "$1"; fi',
          'pi',
          execution.command,
        ],
        cwd: cwd || '.',
      }),
    );

    execution.command = `printf '%s' ${singleQuote(input)} | exec ${singleQuote(pid)} managed exec`;
  };
