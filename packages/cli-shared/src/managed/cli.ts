import { join } from 'node:path';

import { ManagedRequests as COMMANDS, ManagedResults } from '@visor/shared/cli/managed-protocol';
import type { ManagedCommand as Command } from '@visor/shared/cli/managed-protocol';
import { ownKey } from '@visor/shared/object-keys';
import * as z from 'zod/mini';

import { readJsonInput } from '../cli/json-input';
import { errorMessage } from '../error-message';
import { findGitDir } from './git-dir';
import { ManagedError } from './provider';
import type { ManagedProvider } from './provider';

const planProblems = async (provider: ManagedProvider, sourceRepo: string) =>
  typeof provider.container === 'function'
    ? ((await provider.container(sourceRepo).check?.()) ?? [])
    : [];

const assertPlanFits = async (provider: ManagedProvider, sourceRepo: string) => {
  const problems = await planProblems(provider, sourceRepo);

  if (problems.length) {
    throw new ManagedError(
      `${provider.name}'s container plan no longer fits this repo:\n- ${problems.join('\n- ')}\nUpdate visor's ${provider.name} plan to match.`,
    );
  }
};

const prepareWorkspace = async (provider: ManagedProvider, input: unknown) => {
  const parsed = COMMANDS.prepare.parse(input);

  const [{ containerCommand, isContainer }, { prepare }] = await Promise.all([
    import('./containers/container'),
    import('./workspaces/worktree'),
  ]);

  const target = join(parsed.root, parsed.name);

  const container = await isContainer(target).catch(() => false);

  if (container && parsed.mode === 'host') {
    throw new ManagedError(
      'This worktree was prepared in container mode and stays that way. Prepare it in container mode, or use another branch for a host worktree.',
    );
  }

  if (container) parsed.mode = 'container';

  const { prepareVm, vmFolderOf } = await import('./vms/vm-workspace');
  const inVm = await vmFolderOf(target).catch(() => undefined);

  if (inVm && parsed.mode && parsed.mode !== 'vm') {
    throw new ManagedError(
      'This worktree was prepared in VM mode and stays that way. Prepare it in VM mode, or use another branch.',
    );
  }

  if (inVm) parsed.mode = 'vm';

  if (parsed.mode === 'container' && !provider.container) {
    throw new ManagedError(
      `${provider.name} does not support container workspaces. Prepare a host worktree instead.`,
    );
  }

  // A repo change that breaks the plan stops here, by name, rather than as a container failure.
  if (parsed.mode === 'container') await assertPlanFits(provider, parsed.sourceRepo);

  // The worktree is mounted into the container, so the owner's files (env files, agent notes) belong
  // there too, beside what the container plan needs. Its own env comes in as real variables, which
  // env files don't override.
  const planFiles =
    parsed.mode === 'container' && typeof provider.container === 'function'
      ? (provider.container(target).setupFiles ?? [])
      : [];

  const result = await prepare(provider, {
    ...parsed,
    setupFiles: [...new Set([...parsed.setupFiles, ...planFiles])],
  });

  if (parsed.mode === 'container') {
    await assertPlanFits(provider, result.workspace);
    await containerCommand(provider, result.workspace, 'prepare');
  }

  if (parsed.mode === 'vm') {
    const installed = await prepareVm(result.workspace, parsed.vm);

    return { ...result, ...(installed ? { installed } : {}) };
  }

  return result;
};

const startWorkspace = async (provider: ManagedProvider, input: unknown) => {
  const parsed = COMMANDS.start.parse(input);

  const [{ containerCommand, isContainer }, { vmFolderOf }] = await Promise.all([
    import('./containers/container'),
    import('./vms/vm-workspace'),
  ]);

  const container = await isContainer(parsed.workspace);
  const inVm = !container && (await vmFolderOf(parsed.workspace)) !== undefined;
  const saved = container ? 'container' : inVm ? 'vm' : 'host';

  if (parsed.mode && parsed.mode !== saved) {
    throw new ManagedError(
      `This worktree was prepared in ${saved} mode, so it starts that way; omit mode or pass ${saved}.`,
    );
  }

  if (container && parsed.portRange) {
    throw new ManagedError('Container ports are assigned by Docker; omit portRange.');
  }

  if (container) {
    return containerCommand(
      provider,
      parsed.workspace,
      'start',
      parsed.services,
      undefined,
      parsed.host,
    );
  }

  const { start } = await import('./workspaces/services');

  return start(provider, parsed);
};

const restartWorkspace = async (provider: ManagedProvider, input: unknown) => {
  const parsed = COMMANDS.restart.parse(input);

  const [{ isContainer }, { restart }] = await Promise.all([
    import('./containers/container'),
    import('./workspaces/services'),
  ]);

  if (await isContainer(parsed.workspace)) {
    throw new ManagedError(
      'Managed restart is only available for host workspaces. Use managed stop and managed start for this container workspace.',
    );
  }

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

  // oxlint-disable-next-line visor/comments
  // Managed state lives in the worktree's Git directory, so a directory that's gone, or isn't a worktree
  // any more, has no services or containers visor could find.
  if (!(await findGitDir(path))) return IDLE[command];

  const { containerCommand, isContainer } = await import('./containers/container');

  if (await isContainer(path)) {
    if (services) throw new ManagedError('A dev container stops as a whole; omit services.');

    return containerCommand(provider, path, command);
  }

  const { status, stop } = await import('./workspaces/services');

  if (command === 'status') return status(path);

  const result = await stop(path, services);

  if (command !== 'remove') return result;

  const { removeOwnVm } = await import('./vms/vm-workspace');

  await removeOwnVm(path);

  return { removed: true };
};

const HostInputSchema = z.object({ host: z.optional(z.unknown()) });

const runManagedCommand = async (provider: ManagedProvider, command: Command, input: unknown) => {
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
      return prepareWorkspace(provider, input);
    case 'start':
      return startWorkspace(provider, input);
    case 'restart':
      return restartWorkspace(provider, input);
    case 'phone': {
      const parsed = COMMANDS.phone.parse(input);

      const [{ isContainer }, { phone }] = await Promise.all([
        import('./containers/container'),
        import('./workspaces/services'),
      ]);

      if (await isContainer(parsed.workspace)) {
        throw new ManagedError("Phone mode isn't available for dev container worktrees yet.");
      }

      const { vmFolderOf } = await import('./vms/vm-workspace');

      if (await vmFolderOf(parsed.workspace)) {
        throw new ManagedError("Phone mode isn't available for VM worktrees yet.");
      }

      return phone(provider, parsed);
    }
    case 'stop':
    case 'remove':
    case 'status':
      return stopWorkspace(provider, command, input);
    case 'exec': {
      const parsed = COMMANDS.exec.parse(input);
      const { vmFolderOf } = await import('./vms/vm-workspace');
      const vm = await vmFolderOf(parsed.workspace);

      if (vm) {
        const { vmExec } = await import('../vms/devvm');
        const cwd = join(parsed.workspace, parsed.cwd || '.');

        return (await vmExec(vm, cwd, parsed.argv)).exitCode;
      }

      const { containerExec } = await import('./containers/container');

      return containerExec(provider, parsed.workspace, parsed.argv, parsed.cwd || '.');
    }
  }
};

const repositoryOf = (command: Command, input: unknown) => {
  const parsed = COMMANDS[command].parse(input);

  return 'sourceRepo' in parsed ? parsed.sourceRepo : parsed.workspace;
};

const message = (error: unknown) => {
  if (error instanceof z.core.$ZodError) {
    return `Invalid input: ${error.issues.map((issue) => issue.path.join('.') || issue.message).join(', ')}`;
  }

  return errorMessage(error);
};

export type ProviderSelect = (repository: string) => Promise<ManagedProvider>;

export const managedReply = async (select: ProviderSelect, command: Command, input: unknown) => {
  try {
    const provider = await select(repositoryOf(command, input));
    const result = await runManagedCommand(provider, command, input);

    return { ok: true as const, result: ManagedResults[command].parse(result) };
  } catch (error) {
    return { ok: false as const, error: message(error) };
  }
};

/**
 * `visor managed <command>` reads one JSON object on stdin and writes one JSON line:
 * `{"ok":true,"result":…}` or `{"ok":false,"error":"…"}`. Exec streams command output instead.
 */
export const runManaged = async (select: ProviderSelect, args: string[]) => {
  const command = args[0] === undefined ? undefined : ownKey(COMMANDS, args[0]);

  try {
    if (!command || args.length !== 1) {
      throw new ManagedError(`Usage: managed <${Object.keys(COMMANDS).join('|')}>`);
    }

    const input = await readJsonInput();

    if (command === 'exec') {
      const provider = await select(repositoryOf(command, input));

      return ManagedResults.exec.parse(await runManagedCommand(provider, command, input));
    }

    const reply = await managedReply(select, command, input);

    process.stdout.write(`${JSON.stringify(reply)}\n`);

    return reply.ok ? 0 : 1;
  } catch (error) {
    if (command === 'exec') {
      process.stderr.write(`${message(error).replaceAll(/[\r\n]+/g, ' ')}\n`);

      return 2;
    }

    process.stdout.write(`${JSON.stringify({ ok: false, error: message(error) })}\n`);

    return 1;
  }
};
