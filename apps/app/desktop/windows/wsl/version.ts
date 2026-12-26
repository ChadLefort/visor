import type { Wsl } from './command';
import { wslProblem } from './problem';

// oxlint-disable-next-line visor/comments -- Ubuntu 26.04's systemd has no cgroup v1, which WSL mounts before 2.5.1
const OLDEST = '2.5.1';

const ANSWER_MS = 20_000;
const UPDATE_MS = 30 * 60_000;

export const isWslOutdated = async (wsl: Wsl) => {
  const { stdout } = await wsl.run({ args: ['--version'], timeoutMs: ANSWER_MS });
  const version = /\d+\.\d+\.\d+/.exec(stdout)?.[0];

  return !version || Bun.semver.order(version, OLDEST) < 0;
};

// oxlint-disable-next-line visor/comments -- wsl --update stops every distro
/** Only after the person agreed to it, or when they have no distro. */
export const updateWsl = async (wsl: Wsl, signal: AbortSignal) => {
  const result = await wsl.run({ args: ['--update'], timeoutMs: UPDATE_MS, signal });

  if (await isWslOutdated(wsl)) throw wslProblem(result, 'wsl-update-failed');
};
