import { join } from 'node:path';

import {
  type ManagedCommand as Command,
  ManagedRequests as COMMANDS,
  ManagedResults,
} from '@visor/shared/managed-protocol';
import * as z from 'zod/mini';

import { containerCommand, containerExec, isContainer } from './containers/container';
import { findGitDir } from './git-dir';
import { hostRequired, ManagedError, type ManagedProvider } from './provider';
import { readRouting, validateHost } from './proxy/proxy';
import { phone, restart, start, status, stop } from './workspaces/services';
import { prepare } from './workspaces/worktree';

const planProblems = async (provider: ManagedProvider, sourceRepo: string) =>
  typeof provider.container === 'function'
    ? ((await provider.container(sourceRepo).check?.()) ?? [])
    : [];

const assertPlanFits = async (provider: ManagedProvider, sourceRepo: string) => {
  const problems = await planProblems(provider, sourceRepo);

  if (problems.length)
    throw new ManagedError(
      `${provider.name}'s container plan no longer fits this repo:\n- ${problems.join('\n- ')}\nUpdate visor's ${provider.name} plan to match.`,
    );
};

const prepareWorkspace = async (provider: ManagedProvider, input: unknown) => {
  const parsed = COMMANDS.prepare.parse(input);
  const target = join(parsed.root, parsed.name);

  const container = await isContainer(target).catch(
    () => /* A new target may not have container metadata yet. */ false,
  );

  if (container && parsed.mode === 'host')
    throw new ManagedError(
      'This worktree was prepared in container mode and stays that way. Prepare it in container mode, or use another branch for a host worktree.',
    );

  if (container) parsed.mode = 'container';

  if (parsed.mode === 'container' && !provider.container)
    throw new ManagedError(
      `${provider.name} does not support container workspaces. Prepare a host worktree instead.`,
    );

  if (
    parsed.mode === 'container' &&
    provider.hosts &&
    !parsed.host &&
    !(await readRouting(target).catch(
      () =>
        /* Without readable routing metadata a container host must be supplied explicitly. */ undefined,
    ))
  )
    throw hostRequired(provider);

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

  return result;
};

const startWorkspace = async (provider: ManagedProvider, input: unknown) => {
  const parsed = COMMANDS.start.parse(input);
  const container = await isContainer(parsed.workspace);

  const saved = container ? 'container' : 'host';

  if (parsed.mode && parsed.mode !== saved)
    throw new ManagedError(
      `This worktree was prepared in ${saved} mode, so it starts that way; omit mode or pass ${saved}.`,
    );

  if (container && parsed.portRange)
    throw new ManagedError('Container ports are assigned by Docker; omit portRange.');

  return container
    ? containerCommand(provider, parsed.workspace, 'start', parsed.services, undefined, parsed.host)
    : start(provider, parsed);
};

const restartWorkspace = async (provider: ManagedProvider, input: unknown) => {
  const parsed = COMMANDS.restart.parse(input);

  if (await isContainer(parsed.workspace))
    throw new ManagedError(
      'Managed restart is only available for host workspaces. Use managed stop and managed start for this container workspace.',
    );

  return restart(provider, parsed);
};

// What stop, remove and status answer where visor can't have started anything.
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

  // Managed state lives in the worktree's Git folder, so a folder that's gone, or isn't a worktree
  // any more, has no services or containers visor could find.
  if (!(await findGitDir(path))) return IDLE[command];

  if (await isContainer(path)) return containerCommand(provider, path, command);

  if (command === 'status') return status(path);

  const result = await stop(path);

  return command === 'remove' ? { removed: true } : result;
};

export const runManagedCommand = async (
  provider: ManagedProvider,
  command: Command,
  input: unknown,
) => {
  if (
    (command === 'prepare' || command === 'start') &&
    input &&
    typeof input === 'object' &&
    'host' in input
  )
    validateHost(input.host);

  switch (command) {
    case 'provider':
      COMMANDS.provider.parse(input);

      return { id: provider.name, generic: provider.generic === true };
    case 'services':
      COMMANDS.services.parse(input);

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

      if (await isContainer(parsed.workspace))
        throw new ManagedError("Phone mode isn't available for dev container worktrees yet.");

      return phone(provider, parsed);
    }
    case 'stop':
    case 'remove':
    case 'status':
      return stopWorkspace(provider, command, input);
    case 'exec': {
      const parsed = COMMANDS.exec.parse(input);

      return containerExec(provider, parsed.workspace, parsed.argv, parsed.cwd || '.');
    }
  }
};

// Every request names its repository: prepare, doctor and services by source, the rest by worktree.
const repositoryOf = (command: Command, input: unknown) => {
  const parsed = COMMANDS[command].parse(input);

  return 'sourceRepo' in parsed ? parsed.sourceRepo : parsed.workspace;
};

const readStdin = async () => {
  const chunks: Buffer[] = [];

  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);

  return Buffer.concat(chunks).toString('utf8');
};

const message = (error: unknown) => {
  if (error instanceof z.core.$ZodError)
    return `Invalid input: ${error.issues.map((issue) => issue.path.join('.') || issue.message).join(', ')}`;

  if (error instanceof ManagedError) return error.message;

  return error instanceof Error ? error.message : String(error);
};

/** Picks the provider for the repository a request names. */
export type ProviderSelect = (repository: string) => Promise<ManagedProvider>;

/** One command's reply, as `visor managed` writes it and the TUI reads it in-process. */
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
  const [command] = args;

  try {
    if (!command || !Object.hasOwn(COMMANDS, command) || args.length !== 1)
      throw new ManagedError(`Usage: managed <${Object.keys(COMMANDS).join('|')}>`);

    const text = process.stdin.isTTY ? '' : await readStdin();
    const input: unknown = text.trim() ? JSON.parse(text) : {};

    if (command === 'exec') {
      const provider = await select(repositoryOf(command, input));

      return ManagedResults.exec.parse(await runManagedCommand(provider, command, input));
    }

    const reply = await managedReply(select, command as Command, input);

    process.stdout.write(`${JSON.stringify(reply)}\n`);

    return reply.ok ? 0 : 1;
  } catch (error) {
    if (command === 'exec') {
      process.stderr.write(`${message(error).replace(/[\r\n]+/g, ' ')}\n`);

      return 2;
    }

    process.stdout.write(`${JSON.stringify({ ok: false, error: message(error) })}\n`);

    return 1;
  }
};
