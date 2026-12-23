import {
  ManagedReplySchema,
  ManagedRequests,
  ManagedResults,
} from '@visor/shared/cli/managed-protocol';
import type { ManagedCommand } from '@visor/shared/cli/managed-protocol';
import { execa } from 'execa';
import type * as z from 'zod/mini';

import type { ProviderSelect } from './cli';
import { contextEnv } from './docker/context';
import { runDocker } from './docker/run';
import type { DockerRun } from './docker/run';
import { ManagedError } from './provider';
import type { GenericProvider, ManagedProvider } from './provider';
import type { OnStep } from './vms/vm-workspace';

export type ManagedRunner = (
  command: ManagedCommand,
  input: object,
  onStep?: OnStep,
) => Promise<unknown>;

export type ManagedDocker = {
  ready: () => Promise<boolean>;
  run: DockerRun;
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
  generic: () => Promise<GenericProvider>;
};

export const selectProvider =
  ({ claimed = [], generic }: CliProviders): ProviderSelect =>
  async (repository) => {
    for (const registration of claimed) {
      if (await registration.claims(repository)) return registration.load();
    }

    const provider = await generic();

    return { ...provider, generic: true, services: provider.services(repository) };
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
  async (command, input, onStep) =>
    (await import('./cli')).managedReply(select, command, input, onStep);

const localDocker: ManagedDocker = {
  ready: async () => {
    const { exitCode } = await execa('docker', ['info', '--format', '{{.ServerVersion}}'], {
      reject: false,
      timeout: DOCKER_TIMEOUT_MS,
      env: await contextEnv(),
    });

    return exitCode === 0;
  },
  run: runDocker,
};

const call = async <C extends ManagedCommand, S extends z.ZodMiniType>(
  run: ManagedRunner,
  command: C,
  input: z.input<(typeof ManagedRequests)[C]>,
  schema: S,
  onStep?: OnStep,
): Promise<z.infer<S>> => {
  const reply = ManagedReplySchema.safeParse(
    await run(command, ManagedRequests[command].parse(input), onStep),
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
  services: (sourceRepo: string) => call(run, 'services', { sourceRepo }, ManagedResults.services),
  hosts: async (repo: string) => (await select(repo)).hosts,
  prepare: (input: Request<'prepare'>, onStep?: OnStep) =>
    call(run, 'prepare', input, ManagedResults.prepare, onStep),
  start: (input: Request<'start'>) => call(run, 'start', input, ManagedResults.start),
  status: (workspace: string) => call(run, 'status', { workspace }, ManagedResults.status),
  stop: (workspace: string, services?: string[]) =>
    call(run, 'stop', { workspace, services }, ManagedResults.stop),
  remove: (workspace: string) => call(run, 'remove', { workspace }, ManagedResults.remove),
  shell: async (workspace: string) => {
    const [provider, { worktreeShell }] = await Promise.all([
      select(workspace),
      import('./vms/vm-workspace'),
    ]);

    return worktreeShell(provider, workspace);
  },
});

export type ManagedClient = ReturnType<typeof managedClient>;
