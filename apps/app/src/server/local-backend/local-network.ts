import { join } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { isMissing } from '@visor/shared/fs-errors';

import { writeFileAtomic } from '../files/write-atomic';
import { BRIEF_CALL_MS, knock, type PeerFetch, unreachableReason } from '../link/peer-call';
import { capture } from '../processes/capture';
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

type LocalNetworkOptions = {
  /** The profile folder, which keeps the boot a refusal last restarted the backend in. */
  root: string;
  gateway?: () => Promise<string | undefined>;
  fetcher?: PeerFetch;
  /** This boot, as anything that changes with each one. */
  boot?: () => Promise<string>;
  restart?: () => Promise<void>;
  checkMs?: number;
  watchMs?: number;
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  signal?: AbortSignal;
};

const abortableSleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) {
      resolve();

      return;
    }

    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };

    const timer = setTimeout(done, ms);

    timer.unref?.();
    signal?.addEventListener('abort', done, { once: true });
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

const askRouter = async (fetcher: PeerFetch, router: string) => {
  try {
    return `HTTP ${(await knock(fetcher, `http://${router}`, BRIEF_CALL_MS)).status}`;
  } catch (error) {
    return unreachableReason(error);
  }
};

const restartOnce = async (options: LocalNetworkOptions, router: string) => {
  const marker = join(options.root, MARKER);
  const boot = await (options.boot ?? bootTime)();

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
  await (options.restart ?? restartLoginAgent)();
};

export const watchLocalNetwork = async (options: LocalNetworkOptions) => {
  const gateway = options.gateway ?? macGateway;
  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? abortableSleep;
  const until = now() + (options.watchMs ?? WATCH_MS);
  let refusals = 0;

  while (!options.signal?.aborted && now() < until) {
    await sleep(options.checkMs ?? CHECK_MS, options.signal);

    if (options.signal?.aborted) return;

    const router = await gateway();

    if (options.signal?.aborted) return;

    if (!router) continue;

    const answer = await askRouter(fetcher, router);

    if (options.signal?.aborted) return;

    if (!REFUSED.has(answer)) {
      logger.info('The router at {router} gave {answer} after login.', { router, answer });

      return;
    }

    refusals += 1;

    if (refusals === REFUSALS) return restartOnce(options, router);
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

  await watchLocalNetwork({ root: launch.root, signal });
};
