import { isMissing } from '@visor/shared/fs-errors';

import type { Wsl, WslResult } from './command';
import { WslProblem, wslProblem } from './problem';
import { isWslOutdated, updateWsl } from './version';

export type Distro = { name: string; isDefault: boolean; wsl: 1 | 2 };

export type WslState =
  | { kind: 'no-wsl' }
  | { kind: 'no-distro'; others: boolean }
  | { kind: 'distros'; distros: Distro[] };

const ANSWER_MS = 20_000;
const INSTALL_MS = 30 * 60_000;

const ROW = /^(\*)?\s*([\w.-]+)\s.*\s([12])$/;

const NOT_FOR_PEOPLE = /^(docker-desktop(-data)?|rancher-desktop(-data)?|podman-.*)$/;

const parseDistros = (list: string): Distro[] =>
  list.split('\n').flatMap((line) => {
    const [, mark, name, version] = ROW.exec(line.trim()) ?? [];

    return name ? [{ name, isDefault: mark === '*', wsl: version === '1' ? 1 : 2 }] : [];
  });

// oxlint-disable-next-line visor/comments -- wsl.exe leaves the code out for having no distro, and translates the sentence
/** Current versions print no code when there is no distro. Older ones do, as `Wsl/WSL_E_…`. */
const failureCode = ({ stdout }: WslResult) => /\bWsl\/[\w/]+/.exec(stdout)?.[0];

const readFailedList = async (wsl: Wsl, list: WslResult): Promise<WslState> => {
  const code = failureCode(list);

  if (code?.endsWith('WSL_E_WSL_OPTIONAL_COMPONENT_REQUIRED')) return { kind: 'no-wsl' };

  if (code && !code.endsWith('WSL_E_DEFAULT_DISTRO_NOT_FOUND')) {
    throw wslProblem(list, 'wsl-failed');
  }

  const version = await wsl.run({ args: ['--version'], timeoutMs: ANSWER_MS });

  if (list.timedOut || version.timedOut) throw wslProblem(list, 'wsl-failed');

  if (version.exitCode !== 0) return { kind: 'no-wsl' };

  return { kind: 'no-distro', others: false };
};

export const readWslState = async (wsl: Wsl): Promise<WslState> => {
  const list = await wsl
    .run({ args: ['--list', '--verbose'], timeoutMs: ANSWER_MS })
    .catch((error: unknown) => {
      if (isMissing(error)) return undefined;

      throw error;
    });

  if (!list) return { kind: 'no-wsl' };

  if (list.exitCode !== 0) return readFailedList(wsl, list);

  const listed = parseDistros(list.stdout);
  const distros = listed.filter(({ name }) => !NOT_FOR_PEOPLE.test(name));

  return distros.length
    ? { kind: 'distros', distros }
    : { kind: 'no-distro', others: listed.length > 0 };
};

// oxlint-disable-next-line visor/comments -- wsl --install skips the distro, says so in a translated sentence and exits 0 while Windows still has to restart
/**
 * For a WSL without a distro: one that has come since, by hand or from an install that was
 * cancelled here and went on, will do. `restart` when Windows has to restart before it can install
 * one. Updates a WSL that can't run the Ubuntu it would install, unless that would stop the distro
 * of a program like Docker, which takes the person's own press.
 */
export const installUbuntu = async (
  wsl: Wsl,
  signal: AbortSignal,
): Promise<'installed' | 'restart'> => {
  const before = await readWslState(wsl);

  if (before.kind === 'distros') return 'installed';

  if (await isWslOutdated(wsl)) {
    if (before.kind === 'no-distro' && before.others) throw new WslProblem('wsl-outdated');

    await updateWsl(wsl, signal);
  }

  const result = await wsl.run({
    args: ['--install', '--distribution', 'Ubuntu', '--no-launch'],
    timeoutMs: INSTALL_MS,
    signal,
  });

  if (result.exitCode !== 0) throw wslProblem(result, 'ubuntu-failed');

  return (await readWslState(wsl)).kind === 'distros' ? 'installed' : 'restart';
};

export const upgradeDistro = async (wsl: Wsl, name: string, signal: AbortSignal) => {
  const result = await wsl.run({
    args: ['--set-version', name, '2'],
    timeoutMs: INSTALL_MS,
    signal,
  });

  if (result.exitCode !== 0) throw wslProblem(result, 'upgrade-failed');
};
