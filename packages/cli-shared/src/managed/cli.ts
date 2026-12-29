import { join } from 'node:path';

import { ManagedRequests as COMMANDS, ManagedResults } from '@visor/shared/cli/managed-protocol';
import type { ManagedCommand as Command, ManagedRequest } from '@visor/shared/cli/managed-protocol';
import { ownKey } from '@visor/shared/object-keys';
import * as z from 'zod/mini';

import { commandError, failExec, readJsonInput } from '../cli/json-command';
import { findGitDir } from './git-dir';
import { ManagedError } from './provider';
import type { ManagedProvider } from './provider';
import type { OnStep } from './vms/vm-workspace';
import { savedMode } from './workspaces/saved-mode';

const planProblems = async (provider: ManagedProvider, sourceRepo: string) =>
  (await provider.vm?.(sourceRepo).check?.()) ?? [];

const assertPlanFits = async (provider: ManagedProvider, sourceRepo: string) => {
  const problems = await planProblems(provider, sourceRepo);

  if (problems.length) {
    throw new ManagedError(
      `${provider.name}'s VM plan no longer fits this repo:\n- ${problems.join('\n- ')}\nUpdate visor's ${provider.name} plan to match.`,
    );
  }
};

const prepareInVm = async (
  provider: ManagedProvider,
  input: ManagedRequest<'prepare'>,
  onStep?: OnStep,
) => {
  const [{ prepareVm }, { prepare }] = await Promise.all([
    import('./vms/vm-workspace'),
    import('./workspaces/worktree'),
  ]);

  await assertPlanFits(provider, input.sourceRepo);

  const result = await prepare(provider, {
    ...input,
    setupFiles: [
      ...new Set([
        ...input.setupFiles,
        ...(provider.vm?.(join(input.root, input.name)).setupFiles ?? []),
      ]),
    ],
  });

  await assertPlanFits(provider, result.workspace);

  const installed = await prepareVm(provider, result.workspace, {
    clone: input.clone,
    onStep,
  });

  return {
    ...result,
    ...(installed ? { installed: `${installed} in the VM` } : {}),
  };
};

const leftVm = async (workspace: string) => {
  const { leaveGoneVm } = await import('./vms/vm-workspace');

  return leaveGoneVm(workspace);
};

const prepareWorkspace = async (provider: ManagedProvider, input: unknown, onStep?: OnStep) => {
  const parsed = COMMANDS.prepare.parse(input);
  const workspace = join(parsed.root, parsed.name);
  const saved = await savedMode(workspace).catch(() => undefined);
  const moves = saved && parsed.mode && parsed.mode !== saved;

  if (moves && !(await leftVm(workspace))) {
    throw new ManagedError(
      `This worktree was prepared in ${saved} mode and stays that way. Prepare it in ${saved} mode, or use another branch for a ${parsed.mode} worktree.`,
    );
  }

  const request = { ...parsed, mode: moves ? parsed.mode : (saved ?? parsed.mode) };

  if (request.mode === 'vm') return prepareInVm(provider, request, onStep);

  const { prepare } = await import('./workspaces/worktree');

  return prepare(provider, request);
};

const finishSetup = async (provider: ManagedProvider, workspace: string) => {
  const { finishVm } = await import('./vms/vm-workspace');

  await finishVm(provider, workspace);
};

const startWorkspace = async (provider: ManagedProvider, input: unknown) => {
  const parsed = COMMANDS.start.parse(input);
  const saved = (await savedMode(parsed.workspace)) ?? 'host';

  if (parsed.mode && parsed.mode !== saved) {
    throw new ManagedError(
      `This worktree was prepared in ${saved} mode, so it starts that way; omit mode or pass ${saved}.`,
    );
  }

  if (saved === 'vm') await finishSetup(provider, parsed.workspace);

  const { start } = await import('./workspaces/services');

  return start(provider, parsed);
};

const restartWorkspace = async (provider: ManagedProvider, input: unknown) => {
  const parsed = COMMANDS.restart.parse(input);

  if (await savedMode(parsed.workspace)) await finishSetup(provider, parsed.workspace);

  const { restart } = await import('./workspaces/services');

  return restart(provider, parsed);
};

const IDLE = {
  stop: { stopped: 0 },
  remove: { removed: true },
  status: { running: false, services: [] },
} as const;

const stopWorkspace = async (
  provider: ManagedProvider,
  command: 'stop' | 'remove' | 'status',
  input: unknown,
) => {
  const path = COMMANDS[command].parse(input).workspace;
  const services = command === 'stop' ? COMMANDS.stop.parse(input).services : undefined;

  if (!(await findGitDir(path))) return IDLE[command];

  const { status, stop } = await import('./workspaces/services');

  if (command === 'status') return status(path);

  const { removeOwnVm, stopPlannedVm } = await import('./vms/vm-workspace');

  if (command === 'stop') {
    const result = await stop(path, services);

    if (!services) await stopPlannedVm(provider, path);

    return result;
  }

  const { removeOwnCopy } = await import('./vms/own-copy');

  await removeOwnCopy(path);
  await stop(path);
  await removeOwnVm(path);

  return { removed: true };
};

const phoneWorkspace = async (provider: ManagedProvider, input: unknown) => {
  const parsed = COMMANDS.phone.parse(input);

  if (await savedMode(parsed.workspace)) {
    throw new ManagedError("Phone mode isn't available for VM worktrees yet.");
  }

  const { phone } = await import('./workspaces/services');

  return phone(provider, parsed);
};

const execWorkspace = async (provider: ManagedProvider, input: unknown) => {
  const { workspace, argv, cwd, detached } = COMMANDS.exec.parse(input);

  const { worktreeExec } = await import('./vms/vm-workspace');

  const { exitCode } = await worktreeExec(provider, workspace, join(workspace, cwd || '.'), argv, {
    detached,
  });

  return exitCode;
};

const HostInputSchema = z.object({ host: z.optional(z.unknown()) });

const runManagedCommand = async (
  provider: ManagedProvider,
  command: Command,
  input: unknown,
  onStep?: OnStep,
) => {
  if (command === 'prepare' || command === 'start') {
    const { validateHost } = await import('./proxy/proxy');

    validateHost(z.safeParse(HostInputSchema, input).data?.host);
  }

  switch (command) {
    case 'provider':
      return { id: provider.name, generic: provider.generic === true };
    case 'services':
      return provider.services;
    case 'doctor': {
      const problems = await planProblems(provider, COMMANDS.doctor.parse(input).sourceRepo);

      return { ok: problems.length === 0, problems };
    }
    case 'prepare':
      return prepareWorkspace(provider, input, onStep);
    case 'start':
      return startWorkspace(provider, input);
    case 'publish': {
      const { publish } = await import('./vms/publish');

      return publish(provider, COMMANDS.publish.parse(input));
    }
    case 'restart':
      return restartWorkspace(provider, input);
    case 'phone':
      return phoneWorkspace(provider, input);
    case 'stop':
    case 'remove':
    case 'status':
      return stopWorkspace(provider, command, input);
    case 'exec':
      return execWorkspace(provider, input);
  }
};

const repositoryOf = (command: Command, input: unknown) => {
  const parsed = COMMANDS[command].parse(input);

  return 'sourceRepo' in parsed ? parsed.sourceRepo : parsed.workspace;
};

export type ProviderSelect = (repository: string) => Promise<ManagedProvider>;

export const managedReply = async (
  select: ProviderSelect,
  command: Command,
  input: unknown,
  onStep?: OnStep,
) => {
  try {
    const provider = await select(repositoryOf(command, input));
    const result = await runManagedCommand(provider, command, input, onStep);

    return { ok: true as const, result: ManagedResults[command].parse(result) };
  } catch (error) {
    return { ok: false as const, error: commandError(error) };
  }
};

/**
 * `visor managed <command>` reads one JSON object on stdin and writes one JSON line:
 * `{"ok":true,"result":…}` or `{"ok":false,"error":"…"}`. Exec streams command output instead.
 */
export const runManaged = async (select: ProviderSelect, args: string[]) => {
  const command = args[0] === undefined ? undefined : ownKey(COMMANDS, args[0]);

  try {
    if (!command || args.length > (command === 'exec' ? 2 : 1)) {
      throw new ManagedError(`Usage: managed <${Object.keys(COMMANDS).join('|')}>`);
    }

    const input = await readJsonInput(args[1]);

    if (command === 'exec') {
      const provider = await select(repositoryOf(command, input));

      return ManagedResults.exec.parse(await runManagedCommand(provider, command, input));
    }

    const reply = await managedReply(select, command, input, (step) =>
      process.stderr.write(`${JSON.stringify({ step })}\n`),
    );

    process.stdout.write(`${JSON.stringify(reply)}\n`);

    return reply.ok ? 0 : 1;
  } catch (error) {
    if (command === 'exec') return failExec(error);

    process.stdout.write(`${JSON.stringify({ ok: false, error: commandError(error) })}\n`);

    return 1;
  }
};
