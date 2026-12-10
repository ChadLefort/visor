import {
  ManagedReplySchema,
  ManagedRequests,
  ManagedResults,
} from '@visor/shared/cli/managed-protocol';
import type { ManagedCommand } from '@visor/shared/cli/managed-protocol';
import { execa } from 'execa';
import type * as z from 'zod/mini';

import type { ProviderSelect } from './cli';
import { contextEnv } from './containers/context';
import { runContainer } from './containers/run';
import type { ContainerRun } from './containers/run';
import { ManagedError, WORKSPACE_LABEL } from './provider';
import type { ManagedProvider } from './provider';

export type ManagedRunner = (command: ManagedCommand, input: object) => Promise<unknown>;

export type ManagedDocker = {
  ready: () => Promise<boolean>;
  workspaces: () => Promise<string[]>;
  run: ContainerRun;
};

class ManagedFailure extends Error {
  override name = 'ManagedFailure';
}

// Docker answers at once when it's up, so a Docker Desktop that's still starting doesn't hold Home.
const DOCKER_TIMEOUT_MS = 10_000;

type ProviderRegistration = {
  claims: (repository: string) => Promise<boolean> | boolean;
  load: () => Promise<ManagedProvider>;
};

export type CliProviders = {
  claimed?: ProviderRegistration[];
  generic: () => Promise<ManagedProvider>;
};

export const selectProvider =
  ({ claimed = [], generic }: CliProviders): ProviderSelect =>
  async (repository) => {
    for (const registration of claimed) {
      if (await registration.claims(repository)) return registration.load();
    }

    return { ...(await generic()), generic: true };
  };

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

const inProcess =
  (select: ProviderSelect): ManagedRunner =>
  async (command, input) =>
    (await import('./cli')).managedReply(select, command, input);

const docker = async (args: string[]) =>
  execa('docker', args, { reject: false, timeout: DOCKER_TIMEOUT_MS, env: await contextEnv() });

const localDocker: ManagedDocker = {
  ready: async () => (await docker(['info', '--format', '{{.ServerVersion}}'])).exitCode === 0,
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
  run: runContainer,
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
  ownContainer: async (repo: string) => {
    try {
      return typeof (await select(repo)).container === 'function';
    } catch (error) {
      if (error instanceof ManagedError) return false;

      throw error;
    }
  },
  services: (sourceRepo: string) => call(run, 'services', { sourceRepo }, ManagedResults.services),
  hosts: async (repo: string) => (await select(repo)).hosts,
  prepare: (input: Request<'prepare'>) => call(run, 'prepare', input, ManagedResults.prepare),
  start: (input: Request<'start'>) => call(run, 'start', input, ManagedResults.start),
  status: (workspace: string) => call(run, 'status', { workspace }, ManagedResults.status),
  stop: (workspace: string, services?: string[]) =>
    call(run, 'stop', { workspace, services }, ManagedResults.stop),
  remove: (workspace: string) => call(run, 'remove', { workspace }, ManagedResults.remove),
});

export type ManagedClient = ReturnType<typeof managedClient>;
