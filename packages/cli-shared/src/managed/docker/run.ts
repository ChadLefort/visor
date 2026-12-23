import { execa } from 'execa';

import { ManagedError } from '../provider';
import { redact } from '../redact/redact';
import { contextEnv } from './context';

export type DockerRun = (args: string[]) => Promise<{ stdout: string }>;

const TIMEOUT_MS = 12 * 60_000;

export class PortInUseError extends ManagedError {}

export const runDocker: DockerRun = async (args) => {
  const { exitCode, stdout, all } = await execa('docker', args, {
    env: await contextEnv(),
    stdin: 'ignore',
    all: true,
    reject: false,
    timeout: TIMEOUT_MS,
  });

  if (exitCode === 0) return { stdout };

  const output = redact(all ?? '')
    .trim()
    .slice(-2000);

  if (
    /port.*already (?:allocated|in use)|address already in use|failed to bind host port/i.test(
      output,
    )
  ) {
    throw new PortInUseError(output);
  }

  throw new ManagedError(`docker ${args[0]} failed. Check that Docker is running.\n${output}`);
};
