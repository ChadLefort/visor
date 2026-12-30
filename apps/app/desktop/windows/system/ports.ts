import { BACKEND_PORT, BOOTSTRAP_PORT } from '@visor/shared/network';

import { system32 } from './system32';

const PORTS = [BOOTSTRAP_PORT, BACKEND_PORT].map((port) => `:${port}`);
const LOOK_EVERY_MS = 1000;
const LONGEST_WAIT_MS = 5 * 60_000;

const holdsVisorPort = (connections: string) =>
  connections.split('\n').some((line) => {
    const [, here = ''] = line.trim().split(/\s+/);

    return PORTS.some((port) => here.endsWith(port));
  });

const netstat = () =>
  new Response(
    Bun.spawn([system32('NETSTAT.EXE'), '-n'], {
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'ignore',
      windowsHide: true,
    }).stdout,
  ).text();

// oxlint-disable-next-line visor/comments -- https://learn.microsoft.com/windows/win32/winsock/time-wait-state
/**
 * WSL on the PC's own network shares its ports, and Windows holds one for up to two minutes after
 * the last connection to it ended.
 */
export const visorPortsFreed = async (signal: AbortSignal, connections = netstat) => {
  const deadline = performance.now() + LONGEST_WAIT_MS;

  while (performance.now() < deadline && holdsVisorPort(await connections())) {
    signal.throwIfAborted();
    await Bun.sleep(LOOK_EVERY_MS);
  }
};
