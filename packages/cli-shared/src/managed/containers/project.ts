import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

import { sharedStatePath } from '@visor/cli-shared/cli/state';
import { HELD_LOCK, SHARED_LOCK_RETRIES } from '@visor/cli-shared/utils/json-file';
import lockfile from 'proper-lockfile';

import { ManagedError, WORKSPACE_LABEL } from '../provider';
import type { ContainerRun } from './run';

export const lockProject = async (project: string) => {
  const path = sharedStatePath(`managed-project-${project}`);

  await mkdir(dirname(path), { recursive: true });

  return lockfile.lock(path, { realpath: false, ...HELD_LOCK, retries: SHARED_LOCK_RETRIES });
};

export const assertProjectOwner = async (project: string, workspace: string, run: ContainerRun) => {
  const { stdout } = await run('docker', [
    'ps',
    '--all',
    '--filter',
    `label=com.docker.compose.project=${project}`,
    '--format',
    `{{.ID}}\t{{.Label "${WORKSPACE_LABEL}"}}`,
  ]);

  if (
    stdout
      .split('\n')
      .filter(Boolean)
      .some((line) => line.slice(line.indexOf('\t') + 1) !== workspace)
  )
    throw new ManagedError(
      `Another worktree already runs ${project}, or its containers lack this worktree's ${WORKSPACE_LABEL} label (${workspace}). Refusing to change it.`,
    );
};

type Lifecycle<Service> = {
  files: { project: string; workspace: string };
  run: ContainerRun;
  services: Service[];
  cleanup: (remove: boolean) => Promise<unknown>;
  ready: () => Promise<boolean>;
};

/** Stop, remove and status, which both container drivers answer alike once the project is theirs. */
export const lifecycleCommand = async <Service>(
  command: 'stop' | 'remove' | 'status',
  { files, run, services, cleanup, ready }: Lifecycle<Service>,
) => {
  await assertProjectOwner(files.project, files.workspace, run);

  if (command === 'status') {
    const running = await ready();

    return { running, services: running ? services : [], container: { project: files.project } };
  }

  const stopped = services.length;

  await cleanup(command === 'remove');

  return command === 'remove' ? { removed: true } : { stopped };
};

export const ownCompose = (compose: Record<string, unknown>, workspace: string) => {
  const services = compose.services as Record<string, { labels?: Record<string, string> }>;

  for (const service of Object.values(services))
    service.labels = { ...service.labels, [WORKSPACE_LABEL]: workspace };

  return compose;
};
