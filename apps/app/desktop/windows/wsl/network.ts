import type { Wsl } from './command';
import { inspectDistro } from './inspect';
import { WslProblem, wslProblem } from './problem';
import { runScript } from './script';

const INSTALL_MS = 10 * 60_000;
const SHUTDOWN_MS = 60_000;

const INSTALL_AVAHI = `
if command -v avahi-publish >/dev/null; then
  exit
elif command -v apt-get >/dev/null; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update && apt-get install --yes avahi-utils
elif command -v dnf >/dev/null; then
  dnf install --assumeyes avahi avahi-tools && systemctl enable --now avahi-daemon
fi
command -v avahi-publish >/dev/null
`;

export const networkOf = async (wsl: Wsl, distro: string) => {
  const target = await inspectDistro(wsl, distro);

  if (target.kind === 'needs-user') throw new WslProblem('distro-failed', 'It has no user.');

  return target.network;
};

export const installAvahi = async (wsl: Wsl, distro: string, signal: AbortSignal) => {
  const result = await runScript(
    wsl,
    { distro, user: 'root' },
    { body: INSTALL_AVAHI, timeoutMs: INSTALL_MS, signal },
  );

  if (result.exitCode !== 0) throw wslProblem(result, 'avahi-failed');
};

export const shutDownWsl = async (wsl: Wsl) => {
  const result = await wsl.run({ args: ['--shutdown'], timeoutMs: SHUTDOWN_MS });

  if (result.exitCode !== 0) throw wslProblem(result, 'wsl-failed');
};
