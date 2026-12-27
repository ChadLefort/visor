import type { LocalLaunchErrorCode } from '@visor/shared/build/desktop-runtime';

import type { WslResult } from './command';

export type WslProblemCode =
  | 'wsl-failed'
  | 'wsl-outdated'
  | 'wsl-update-failed'
  | 'virtualization-off'
  | 'distro-failed'
  | 'unsupported-distro'
  | 'tools-missing'
  | 'ubuntu-failed'
  | 'upgrade-failed'
  | 'user-failed'
  | 'avahi-failed'
  | 'network-failed'
  | 'offline'
  | 'download-failed'
  | 'wrong-download'
  | 'unpack-failed'
  | 'unreachable'
  | 'stop-failed'
  | LocalLaunchErrorCode;

export class WslProblem extends Error {
  constructor(
    readonly code: WslProblemCode,
    readonly detail?: string,
  ) {
    super(detail ? `${code}: ${detail}` : code);
  }
}

const NO_VIRTUAL_MACHINES =
  /HCS_E_HYPERV_NOT_INSTALLED|0x80370102|WSL_E_VIRTUAL_MACHINE_PLATFORM_REQUIRED/;

export const wslProblem = ({ stdout, stderr }: WslResult, code: WslProblemCode) => {
  const said = `${stdout}\n${stderr}`.trim();

  return new WslProblem(NO_VIRTUAL_MACHINES.test(said) ? 'virtualization-off' : code, said);
};
