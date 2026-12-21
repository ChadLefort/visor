import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { getLogger } from '@logtape/logtape';
import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import { isMissing } from '@visor/shared/fs-errors';

import { capture } from '~/lib/processes/capture';

import { BRIEF_CALL_MS, knock, unreachableReason } from '../link/peer-call';
import { macGateway } from '../sharing/lan-address';
import { daemonLaunch, restartLoginAgent, startedByLoginAgent } from './login-agent';

const logger = getLogger(['visor', 'backend', 'local-network']);

const CHECK_MS = 15_000;
const WATCH_MS = 10 * 60_000;

// What a connection macOS's Local Network privacy refuses fails with, at once.
const REFUSED = new Set(['EHOSTUNREACH', 'EPERM', 'EACCES']);

// Twice in a row, so a network still coming up isn't taken for macOS refusing it.
const REFUSALS = 2;

// The boot whose refusal last restarted the backend, so it restarts once a boot and never loops.
const MARKER = 'local-network-restart';

// oxlint-disable-next-line visor/comments -- an aborted delay rejects
// A stopped watch ends at the loop's own check, not with an error.
const pause = (ms: number, signal?: AbortSignal) =>
  delay(ms, undefined, { signal, ref: false }).catch((error: unknown) => {
    if (!signal?.aborted) throw error;
  });

const bootTime = async () => {
  const { stdout } = await capture(['/usr/sbin/sysctl', '-n', 'kern.boottime'], {
    env: { PATH: '/usr/bin:/bin:/usr/sbin', LC_ALL: 'C' },
    timeout: 3000,
  });

  const seconds = /\bsec = (\d+)/.exec(stdout)?.[1];

  if (!seconds) throw new Error("macOS didn't say when it started.");

  return seconds;
};

const askRouter = async (router: string) => {
  try {
    return `HTTP ${(await knock(fetch, `http://${router}`, BRIEF_CALL_MS)).status}`;
  } catch (error) {
    return unreachableReason(error);
  }
};

const restartOnce = async (root: string, router: string) => {
  const marker = join(root, MARKER);
  const boot = await bootTime();

  const restarted = await Bun.file(marker)
    .text()
    .catch((error: unknown) => {
      if (isMissing(error)) return undefined;

      throw error;
    });

  if (restarted === boot) {
    logger.warning(
      'macOS still refuses Visor the local network after restarting it. Check Visor in System Settings, Privacy & Security, Local Network.',
    );

    return;
  }

  await writeFileAtomic(marker, boot);
  logger.warning(
    'macOS refuses Visor the local network since it started at login (the router at {router} is unreachable), so launchd starts it again.',
    { router },
  );
  await restartLoginAgent();
};

const watchLocalNetwork = async (root: string, signal?: AbortSignal) => {
  const until = Date.now() + WATCH_MS;
  let refusals = 0;

  while (!signal?.aborted && Date.now() < until) {
    await pause(CHECK_MS, signal);

    if (signal?.aborted) return;

    const router = await macGateway();

    if (signal?.aborted) return;

    if (!router) continue;

    const answer = await askRouter(router);

    if (signal?.aborted) return;

    if (!REFUSED.has(answer)) {
      logger.info('The router at {router} gave {answer} after login.', { router, answer });

      return;
    }

    refusals += 1;

    if (refusals === REFUSALS) return restartOnce(root, router);
  }
};

/**
 * macOS's Local Network privacy can refuse the backend the login agent starts at login every local
 * address for as long as that process runs, while the internet works and the same backend started
 * later is let through. Only that backend watches for it.
 */
export const watchLocalNetworkAfterLogin = async (signal?: AbortSignal) => {
  const launch = daemonLaunch();

  if (process.platform !== 'darwin' || !launch || !startedByLoginAgent()) return;

  await watchLocalNetwork(launch.root, signal);
};
