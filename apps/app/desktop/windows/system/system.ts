import { homedir, release, uptime, userInfo } from 'node:os';
import { join } from 'node:path';

import { APP_NAME } from '@visor/shared/build/desktop-runtime';
import { BACKEND_PORT, BOOTSTRAP_PORT } from '@visor/shared/network';

import { decode } from '../wsl/command';
import { withMirroredNetworking } from '../wsl/wsl-conf';
import { visorPortsFreed } from './ports';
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

const POWERSHELL = system32('WindowsPowerShell', 'v1.0', 'powershell.exe');
const QUIETLY = ['-NoProfile', '-NonInteractive', '-Command'];

const script = (...lines: string[]) => [`$ErrorActionPreference = 'Stop'`, ...lines].join('; ');

const runAsAdministrator = (program: string, args: readonly string[]) =>
  run(POWERSHELL, [
    ...QUIETLY,
    script(
      `$started = Start-Process -FilePath ${powershellString(program)} -ArgumentList ${args.map(powershellString).join(', ')} -Verb RunAs -WindowStyle Hidden -Wait -PassThru`,
      'exit $started.ExitCode',
    ),
  ]);

// oxlint-disable-next-line visor/comments -- wsl.exe installs a distro for the account it runs as
/**
 * Installs WSL without a distro: a standard user's prompt is answered with an administrator's
 * account, and a distro installed there would belong to that account.
 */
const installWsl = () =>
  runAsAdministrator(system32('wsl.exe'), ['--install', '--no-distribution']);

// oxlint-disable-next-line visor/comments -- https://learn.microsoft.com/windows/wsl/networking#mirrored-mode-networking
const WSL_FIREWALL = '{40E0AC32-46A5-438A-A0B2-2B479E8F2E90}';
const FIRST_MIRRORING_WINDOWS = 22_621;

const openPorts = () =>
  runAsAdministrator(POWERSHELL, [
    ...QUIETLY,
    script(
      `Remove-NetFirewallHyperVRule -Name ${APP_NAME} -ErrorAction SilentlyContinue`,
      `New-NetFirewallHyperVRule -Name ${APP_NAME} -DisplayName ${APP_NAME} -Direction Inbound -VMCreatorId '${WSL_FIREWALL}' -Protocol TCP -LocalPorts ${BOOTSTRAP_PORT},${BACKEND_PORT} -Profiles Private`,
    ),
  ]);

const mirrorNetwork = async () => {
  const file = Bun.file(join(homedir(), '.wslconfig'));
  const conf = (await file.exists()) ? decode(await file.bytes()) : '';

  await file.write(withMirroredNetworking(conf));
};

export const windowsSystem = {
  installWsl,
  canMirrorNetwork: () => Number(release().split('.')[2]) >= FIRST_MIRRORING_WINDOWS,
  openPorts,
  mirrorNetwork,
  visorPortsFreed,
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
