import {
  type ManagedCommand,
  ManagedReplySchema,
  ManagedRequests,
  ManagedResults,
} from '@visor/shared/managed-protocol';
import { execa } from 'execa';
import type * as z from 'zod/mini';

import type { ProviderSelect } from './cli';
import { contextEnv } from './containers/context';
import { ManagedError, type ManagedProvider, WORKSPACE_LABEL } from './provider';

/** Runs one managed command and resolves with its JSON reply, still unchecked. */
export type ManagedRunner = (command: ManagedCommand, input: object) => Promise<unknown>;

/** What the TUI asks Docker itself: whether it's up, and which worktrees have containers running. */
export type ManagedDocker = {
  ready: () => Promise<boolean>;
  workspaces: () => Promise<string[]>;
};

/** A managed command that refused or failed, with the CLI's own message. */
export class ManagedFailure extends Error {
  override name = 'ManagedFailure';
}

// Docker answers at once when it's up, so a Docker Desktop that's still starting doesn't hold Home.
const DOCKER_TIMEOUT_MS = 10_000;

/** A provider for the repositories it claims, like a monorepo that names itself in package.json. */
type ProviderRegistration = {
  claims: (repository: string) => Promise<boolean> | boolean;
  load: () => Promise<ManagedProvider>;
};

/** A CLI's managed providers: ones that claim repositories, in order, and the generic one for the rest. */
export type CliProviders = {
  claimed?: ProviderRegistration[];
  generic: () => Promise<ManagedProvider>;
};

/** Picks the CLI's provider for a repository, as `visor managed` and the TUI both do. */
export const selectProvider =
  ({ claimed = [], generic }: CliProviders): ProviderSelect =>
  async (repository) => {
    for (const registration of claimed)
      if (await registration.claims(repository)) return registration.load();

    return { ...(await generic()), generic: true };
  };

/** What the CLI's provider for a workspace maintains; nothing where it can't manage it. */
export const providerMaintenance = (providers: CliProviders) => {
  const select = selectProvider(providers);

  return async (workspace: string) => {
    try {
      return (await select(workspace)).maintenance;
    } catch (error) {
      if (error instanceof ManagedError) return undefined;

      throw error;
    }
  };
};

/** This visor's own managed commands, run in-process; the implementation loads on first use. */
const inProcess =
  (select: ProviderSelect): ManagedRunner =>
  async (command, input) =>
    (await import('./cli')).managedReply(select, command, input);

const docker = async (args: string[]) =>
  execa('docker', args, { reject: false, timeout: DOCKER_TIMEOUT_MS, env: await contextEnv() });

const localDocker: ManagedDocker = {
  ready: async () => (await docker(['info', '--format', '{{.ServerVersion}}'])).exitCode === 0,
  // Every container of a managed stack carries its worktree's path, so one look finds them all.
  workspaces: async () => {
    const { stdout, exitCode } = await docker([
      'ps',
      '--filter',
      `label=${WORKSPACE_LABEL}`,
      '--format',
      `{{.Label "${WORKSPACE_LABEL}"}}`,
    ]);

    return exitCode === 0
      ? [...new Set(stdout.split('\n').map((line) => line.trim()))].filter(Boolean)
      : [];
  },
};

const call = async <C extends ManagedCommand, S extends z.ZodMiniType>(
  run: ManagedRunner,
  command: C,
  input: z.input<(typeof ManagedRequests)[C]>,
  schema: S,
): Promise<z.infer<S>> => {
  const reply = ManagedReplySchema.safeParse(
    await run(command, ManagedRequests[command].parse(input)),
  );

  if (!reply.success) throw new ManagedFailure(`visor managed ${command} gave an invalid answer.`);

  if (!reply.data.ok) throw new ManagedFailure(reply.data.error);

  const result = schema.safeParse(reply.data.result);

  if (!result.success) throw new ManagedFailure(`visor managed ${command} gave an invalid answer.`);

  return result.data;
};

type Request<C extends ManagedCommand> = z.input<(typeof ManagedRequests)[C]>;

/** The managed commands the TUI uses, each request and answer checked against the shared protocol. */
export const managedClient = ({
  select,
  run = inProcess(select),
  docker = localDocker,
}: {
  select: ProviderSelect;
  run?: ManagedRunner;
  docker?: ManagedDocker;
}) => ({
  docker,
  /** Whether the provider for `repo` brings its own container, so visor's generic one never stands in. */
  ownContainer: async (repo: string) => {
    try {
      return typeof (await select(repo)).container === 'function';
    } catch (error) {
      if (error instanceof ManagedError) return false;

      throw error;
    }
  },
  services: (sourceRepo: string) => call(run, 'services', { sourceRepo }, ManagedResults.services),
  prepare: (input: Request<'prepare'>) => call(run, 'prepare', input, ManagedResults.prepare),
  start: (input: Request<'start'>) => call(run, 'start', input, ManagedResults.start),
  status: (workspace: string) => call(run, 'status', { workspace }, ManagedResults.status),
  stop: (workspace: string) => call(run, 'stop', { workspace }, ManagedResults.stop),
  remove: (workspace: string) => call(run, 'remove', { workspace }, ManagedResults.remove),
});

export type ManagedClient = ReturnType<typeof managedClient>;
