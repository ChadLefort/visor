import { realpath } from 'node:fs/promises';
import { basename, isAbsolute, relative, resolve } from 'node:path';

import type { Context } from '@earendil-works/chord/context';
import type { BashExecution } from '@earendil-works/pi-durable/tools';
import { runsOffHost } from '@visor/shared/chats/ticket';
import { ManagedRequests } from '@visor/shared/cli/managed-protocol';
import { isMissing } from '@visor/shared/fs-errors';
import { contains } from '@visor/shared/profile/paths.node';
import { singleQuote } from '@visor/shared/terminal/shell-quote';

import { cliExecutable } from '~/server/cli/executable';
import { isCodePath } from '~/server/code/files/code-access';
import { canonicalPath } from '~/server/files/access';
import type { ShellPreparationApi } from '~/server/sandbox/tools';
import { vmExecution } from '~/server/vms/execution';
import { ItemDoc, readOwner, WorkspaceDoc } from '~/server/workflow/documents';
import { writesOutsideTemporary } from '~/server/workflow/read-only-commands';
import { evaluatesValues } from '~/server/workflow/shell';
import { parsed, shellCommandWords } from '~/server/workflow/shell-execution';

const HOST_TOOLS = new Set(['git', 'gh', 'jira']);
const NEUTRAL = new Set(['cd', 'echo', 'printf']);

const hostCommand = ([name = '', subcommand]: string[], managed: ReadonlySet<string>) =>
  HOST_TOOLS.has(basename(name)) ||
  (subcommand === 'managed' && (managed.has(name) || managed.has(basename(name))));

const staysInside = (root: string, directory: string, target: string) =>
  !target.split('/').includes('..') &&
  isCodePath(relative(root, canonicalPath(resolve(directory, target))));

const runsOnHost = (
  command: string,
  managed: ReadonlySet<string>,
  root: string,
  directory: string,
) => {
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

  const read = parsed(command);

  const setsByName = words.some(
    ([name = '', option = '']) => basename(name) === 'printf' && option.startsWith('-v'),
  );

  if (setsByName || evaluatesValues(command) || read.some(({ hidesCommands }) => hidesCommands)) {
    throw new Error(
      'Run git, gh, jira and managed commands in separate shell calls from process substitutions, function definitions, brace expansion, arithmetic, `printf -v` and anything else that can hide what runs.',
    );
  }

  const moves = words.some(([name = '']) => basename(name) === 'cd');

  const redirectsOut = read.some(
    ({ targets, expandedTargets }) =>
      expandedTargets.some(writesOutsideTemporary) ||
      targets
        .filter(writesOutsideTemporary)
        .some((target) => moves || !staysInside(root, directory, target)),
  );

  if (redirectsOut) {
    throw new Error(
      'With git, gh, jira and managed commands, a redirect can only write to a literal path in the worktree, without a cd, or in /tmp. Write other files in separate shell calls.',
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
  const directory = await realpath(execution.cwd);

  if (!contains(root, directory)) return;

  if (!runsOnHost(execution.command, managed, root, directory)) await vmExecution(execution, vm);
};

// Bash's prepare runs inside execute, after ToolTask's beforeTool guard has allowed the original.
export const prepareWorkspaceExecution = async (
  execution: BashExecution,
  api: ShellPreparationApi,
  context: Context,
) => {
  const owner = await readOwner(api, api.conversationId, context);
  const workspace = await api.snapshot(WorkspaceDoc, owner, context);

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

  if (runsOnHost(execution.command, managed, root, directory)) return;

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
