import { realpath } from 'node:fs/promises';
import { basename, isAbsolute, relative } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import type { BashExecution } from '@earendil-works/pi-durable/tools';
import { runsOffHost } from '@visor/shared/chats/ticket';
import { ManagedRequests } from '@visor/shared/cli/managed-protocol';
import { isMissing } from '@visor/shared/fs-errors';
import { contains } from '@visor/shared/profile/paths.node';
import { singleQuote } from '@visor/shared/terminal/shell-quote';

import { cliExecutable } from '~/server/cli/executable';
import type { ShellPreparationApi } from '~/server/sandbox/tools';
import { vmExecution } from '~/server/vms/execution';
import { ItemDoc, readOwner, WorkspaceDoc } from '~/server/workflow/documents';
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
      'Run git, gh, jira and managed commands in separate shell calls from commands for the worktree, in code mode too.',
    );
  }

  return true;
};

const runInDirectoryVm = async (
  execution: BashExecution,
  vm: string,
  managed: ReadonlySet<string>,
) => {
  const root = await realpath(vm).catch(() => vm);

  if (!contains(root, await realpath(execution.cwd))) return;

  if (!runsOnHost(execution.command, managed)) await vmExecution(execution, vm);
};

// Bash's prepare runs inside execute, after ToolTask's beforeTool guard has allowed the original.
export const prepareWorkspaceExecution = async (
  execution: BashExecution,
  api: ShellPreparationApi,
  context: Context,
) => {
  const owner = await readOwner(api, api.conversationId, context);
  const workspace = await api.snapshot(WorkspaceDoc, owner, context);

  // The owner's own visor can have any name, and its managed commands run on the host too.
  const pid = cliExecutable();
  const managed = new Set(['visor', pid]);

  if (!workspace?.workspace) {
    const item = (await api.snapshot(ItemDoc, owner, context))?.item;

    if (item?.workspaceRuntime === 'vm' && item.vm) {
      await runInDirectoryVm(execution, item.vm, managed);
    }

    return;
  }

  if (!workspace.sourceRepo || !runsOffHost(workspace.mode)) return;

  const root = await realpath(workspace.workspace).catch((error: unknown) => {
    if (isMissing(error)) return undefined;

    throw error;
  });

  if (!root) return;

  const directory = await realpath(execution.cwd);
  const cwd = relative(root, directory);

  if (cwd === '..' || cwd.startsWith('../') || isAbsolute(cwd)) return;

  if (runsOnHost(execution.command, managed)) return;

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
