import { join } from 'node:path';

import { ManagedRequests as COMMANDS, ManagedResults } from '@visor/shared/cli/managed-protocol';
import type { ManagedCommand as Command, ManagedRequest } from '@visor/shared/cli/managed-protocol';
import { ownKey } from '@visor/shared/object-keys';
import * as z from 'zod/mini';

import { commandError, failExec, readJsonInput } from '../cli/json-command';
import { findGitDir } from './git-dir';
import { ManagedError } from './provider';
import type { ManagedProvider } from './provider';
import { savedMode } from './workspaces/saved-mode';

type Plans = Partial<Record<'container' | 'vm', { check?: () => Promise<string[]> }>>;

const plansOf = (provider: ManagedProvider, workspace: string): Plans => ({
  ...(typeof provider.container === 'function' ? { container: provider.container(workspace) } : {}),
  ...(provider.vm ? { vm: provider.vm(workspace) } : {}),
});

const planProblems = async (provider: ManagedProvider, sourceRepo: string) => {
  const found = await Promise.all(
    Object.values(plansOf(provider, sourceRepo)).map(async (plan) => (await plan.check?.()) ?? []),
  );

  return [...new Set(found.flat())];
};

const assertPlanFits = async (
  provider: ManagedProvider,
  sourceRepo: string,
  mode: 'container' | 'vm',
) => {
  const problems = (await plansOf(provider, sourceRepo)[mode]?.check?.()) ?? [];

  if (problems.length) {
    throw new ManagedError(
      `${provider.name}'s ${mode === 'vm' ? 'VM' : 'container'} plan no longer fits this repo:\n- ${problems.join('\n- ')}\nUpdate visor's ${provider.name} plan to match.`,
    );
  }
};

const prepareContainer = async (provider: ManagedProvider, input: ManagedRequest<'prepare'>) => {
  if (!provider.container) {
    throw new ManagedError(
      `${provider.name} does not support container workspaces. Prepare a host worktree instead.`,
    );
  }

  // A repo change that breaks the plan stops here, by name, rather than as a container failure.
  await assertPlanFits(provider, input.sourceRepo, 'container');

  // The worktree is mounted into the container, so the owner's files (env files, agent notes) belong
  // there too, beside what the container plan needs. Its own env comes in as real variables, which
  // env files don't override.
  const planFiles =
    typeof provider.container === 'function'
      ? (provider.container(join(input.root, input.name)).setupFiles ?? [])
      : [];

  const [{ containerCommand }, { prepare }] = await Promise.all([
    import('./containers/container'),
    import('./workspaces/worktree'),
  ]);

  const result = await prepare(provider, {
    ...input,
    setupFiles: [...new Set([...input.setupFiles, ...planFiles])],
  });

  await assertPlanFits(provider, result.workspace, 'container');
  await containerCommand(provider, result.workspace, 'prepare');

  return result;
};

const prepareInVm = async (provider: ManagedProvider, input: ManagedRequest<'prepare'>) => {
  const [{ prepareVm }, { prepare }] = await Promise.all([
    import('./vms/vm-workspace'),
    import('./workspaces/worktree'),
  ]);

  await assertPlanFits(provider, input.sourceRepo, 'vm');

  const result = await prepare(provider, {
    ...input,
    setupFiles: [
      ...new Set([
        ...input.setupFiles,
        ...(provider.vm?.(join(input.root, input.name)).setupFiles ?? []),
      ]),
    ],
  });

  await assertPlanFits(provider, result.workspace, 'vm');

  const { installed, shared } = await prepareVm(provider, result.workspace, {
    vm: input.vm,
    clone: input.clone,
    onStep: (step) => process.stderr.write(`${JSON.stringify({ step })}\n`),
  });

  return {
    ...result,
    ...(installed ? { installed: `${installed} in the VM` } : {}),
    ...(shared ? { vm: shared } : {}),
  };
};

const prepareWorkspace = async (provider: ManagedProvider, input: unknown) => {
  const parsed = COMMANDS.prepare.parse(input);
  const saved = await savedMode(join(parsed.root, parsed.name)).catch(() => undefined);

  if (saved && parsed.mode && parsed.mode !== saved) {
    throw new ManagedError(
      `This worktree was prepared in ${saved} mode and stays that way. Prepare it in ${saved} mode, or use another branch for a ${parsed.mode} worktree.`,
    );
  }

  const request = { ...parsed, mode: saved ?? parsed.mode };

  if (request.mode === 'container') return prepareContainer(provider, request);

  if (request.mode === 'vm') return prepareInVm(provider, request);

  const { prepare } = await import('./workspaces/worktree');

  return prepare(provider, request);
};

const startWorkspace = async (provider: ManagedProvider, input: unknown) => {
  const parsed = COMMANDS.start.parse(input);
  const saved = (await savedMode(parsed.workspace)) ?? 'host';

  if (parsed.mode && parsed.mode !== saved) {
    throw new ManagedError(
      `This worktree was prepared in ${saved} mode, so it starts that way; omit mode or pass ${saved}.`,
    );
  }

  if (saved === 'container') {
    if (parsed.portRange) {
      throw new ManagedError('Container ports are assigned by Docker; omit portRange.');
    }

    const { containerCommand } = await import('./containers/container');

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

  if ((await savedMode(parsed.workspace)) === 'container') {
    throw new ManagedError(
      'Managed restart is only available for host workspaces. Use managed stop and managed start for this container workspace.',
    );
  }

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

  // oxlint-disable-next-line visor/comments
  // Managed state lives in the worktree's Git directory, so a directory that's gone, or isn't a worktree
  // any more, has no services or containers visor could find.
  if (!(await findGitDir(path))) return IDLE[command];

  if ((await savedMode(path)) === 'container') {
    if (services) throw new ManagedError('A dev container stops as a whole; omit services.');

    const { containerCommand } = await import('./containers/container');

    return containerCommand(provider, path, command);
  }

  const { status, stop } = await import('./workspaces/services');

  if (command === 'status') return status(path);

  const result = await stop(path, services);
  const { removeOwnVm, stopPlannedVm } = await import('./vms/vm-workspace');

  if (command !== 'remove') {
    if (!services) await stopPlannedVm(provider, path);

    return result;
  }

  await removeOwnVm(path);

  return { removed: true };
};

const phoneWorkspace = async (provider: ManagedProvider, input: unknown) => {
  const parsed = COMMANDS.phone.parse(input);
  const saved = await savedMode(parsed.workspace);

  if (saved) {
    throw new ManagedError(
      `Phone mode isn't available for ${saved === 'vm' ? 'VM' : 'dev container'} worktrees yet.`,
    );
  }

  const { phone } = await import('./workspaces/services');

  return phone(provider, parsed);
};

const execWorkspace = async (provider: ManagedProvider, input: unknown) => {
  const { workspace, argv, cwd } = COMMANDS.exec.parse(input);

  if ((await savedMode(workspace)) === 'vm') {
    const { worktreeExec } = await import('./vms/vm-workspace');

    return (await worktreeExec(provider, workspace, join(workspace, cwd || '.'), argv)).exitCode;
  }

  const { containerExec } = await import('./containers/container');

  return containerExec(provider, workspace, argv, cwd || '.');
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
    case 'publish': {
      const { publish } = await import('./workspaces/services');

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

export const managedReply = async (select: ProviderSelect, command: Command, input: unknown) => {
  try {
    const provider = await select(repositoryOf(command, input));
    const result = await runManagedCommand(provider, command, input);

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
    if (command === 'exec') return failExec(error);

    process.stdout.write(`${JSON.stringify({ ok: false, error: commandError(error) })}\n`);

    return 1;
  }
};
