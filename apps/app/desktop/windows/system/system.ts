import { uptime, userInfo } from 'node:os';

import { APP_NAME } from '@visor/shared/build/desktop-runtime';

import { system32 } from './system32';

const RUN_ONCE = String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\RunOnce`;

const run = async (program: string, args: readonly string[]) => {
  const child = Bun.spawn([program, ...args], {
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'ignore',
    windowsHide: true,
  });

  return (await child.exited) === 0;
};

const powershellString = (value: string) => `'${value.replaceAll("'", "''")}'`;

// oxlint-disable-next-line visor/comments -- wsl.exe installs a distro for the account it runs as
/**
 * Installs WSL without a distro: a standard user's prompt is answered with an administrator's
 * account, and a distro installed there would belong to that account.
 */
const installWsl = () =>
  run(system32('WindowsPowerShell', 'v1.0', 'powershell.exe'), [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    [
      `$ErrorActionPreference = 'Stop'`,
      `$install = Start-Process -FilePath ${powershellString(system32('wsl.exe'))} -ArgumentList '--install', '--no-distribution' -Verb RunAs -WindowStyle Hidden -Wait -PassThru`,
      'exit $install.ExitCode',
    ].join('; '),
  ]);

export const windowsSystem = {
  installWsl,
  openAfterRestart: async (launcher: string) => {
    const saved = await run(system32('reg.exe'), [
      'add',
      RUN_ONCE,
      '/v',
      APP_NAME,
      '/t',
      'REG_SZ',
      '/d',
      `"${launcher}"`,
      '/f',
    ]);

    if (!saved) throw new Error('Windows did not save that Visor opens after the restart.');
  },
  restart: async () => {
    if (!(await run(system32('shutdown.exe'), ['/r', '/t', '0']))) {
      throw new Error('Windows did not restart.');
    }
  },
  bootedAt: () => Date.now() - uptime() * 1000,
  userName: () => userInfo().username,
};

export type WindowsSystem = typeof windowsSystem;
