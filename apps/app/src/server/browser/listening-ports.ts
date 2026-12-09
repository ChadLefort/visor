import { DESKTOP_DEBUG_PORT } from '@visor/shared/build/desktop-runtime';
import { BACKEND_PORT, DEMO_PORT } from '@visor/shared/network';

import { capture } from '~/server/processes/capture';
import { BOOTSTRAP_PORT } from '~/server/sharing/bootstrap';

const SKIPPED = new Set([BACKEND_PORT, DEMO_PORT, BOOTSTRAP_PORT, 9222, DESKTOP_DEBUG_PORT]);

/** Apps pick random ports from here; dev servers use fixed ones below it. */
const EPHEMERAL = 49_152;

/** Things macOS and browsers listen with, which aren't anyone's dev server. */
const SYSTEM = new Set(['ControlCenter', 'rapportd', 'sharingd', 'Google Chrome', 'Safari']);

/** `host` is where to reach it: Vite on macOS listens on IPv6 loopback only. */
export type Listening = { port: number; command: string; host: string };

const reachable = (address: string) =>
  address === '[::1]' || address === '[::]' ? '[::1]' : '127.0.0.1';

/** Ports from `lsof -F pcn` output: a `c` line names the process, `n` lines its listening sockets. */
export const listeningPorts = (output: string): Listening[] => {
  const ports = new Map<number, Listening>();
  let command = '';

  for (const line of output.split('\n')) {
    if (line.startsWith('c')) command = line.slice(1);

    const port = line.startsWith('n') ? Number(/:(\d+)$/.exec(line)?.[1]) : Number.NaN;

    const address = /^n(\*|127\.0\.0\.1|\[::1\]|\[::\]|localhost):/.exec(line)?.[1];
    const local = address !== undefined;

    const candidate =
      port >= 1024 && port < EPHEMERAL && !SKIPPED.has(port) && !SYSTEM.has(command);

    if (local && candidate && !ports.has(port)) {
      ports.set(port, { port, command, host: reachable(address) });
    }
  }

  return [...ports.values()];
};

export const runLsof = async (signal: AbortSignal) => {
  const uid = process.getuid?.();

  const { stdout } = await capture(
    [
      'lsof',
      '-nP',
      '-iTCP',
      '-sTCP:LISTEN',
      ...(uid === undefined ? [] : ['-a', '-u', String(uid)]),
      '-F',
      'pcn',
    ],
    { stderr: 'ignore', signal },
  );

  return stdout;
};
