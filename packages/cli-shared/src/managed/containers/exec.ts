import { SUPERVISE } from '@visor/cli-shared/supervise/supervise';

import { CREDENTIALS_FILE } from './run';
import type { ContainerRun } from './run';

export const runContainerExec = (
  run: ContainerRun,
  command: 'docker' | 'devcontainer',
  prefix: string[],
  argv: string[],
  options: NonNullable<Parameters<ContainerRun>[2]> = {},
) =>
  run(
    command,
    [
      ...prefix,
      'bash',
      '-c',
      SUPERVISE,
      'managed-exec',
      options.input === undefined ? '' : CREDENTIALS_FILE,
      ...argv,
    ],
    { ...options, heartbeat: true },
  );
