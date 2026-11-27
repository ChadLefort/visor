import { join } from 'node:path';

import { getLogger } from '@logtape/logtape';

import { writeFileAtomic } from '../files/write-atomic';
import { knock, type PeerFetch, unreachableReason } from '../link/peer-call';
import { capture } from '../processes/capture';
import { macGateway } from '../sharing/lan-address';
import { daemonLaunch, restartLoginAgent, startedByLoginAgent } from './login-agent';

const logger = getLogger(['visor', 'backend', 'local-network']);

// How often the router is asked while the network comes up, and for how long after the start.
const CHECK_MS = 15_000;
const WATCH_MS = 10 * 60_000;
const KNOCK_MS = 2500;

// What a connection macOS's Local Network privacy refuses fails with, at once.
const REFUSED = 'EHOSTUNREACH';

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
};

const bootTime = async () => {
  const { stdout } = await capture(['/usr/sbin/sysctl', '-n', 'kern.boottime'], {
    env: { PATH: '/usr/bin:/bin:/usr/sbin', LC_ALL: 'C' },
    timeout: 3000,
  });

  const seconds = /\bsec = (\d+)/.exec(stdout)?.[1];

  if (!seconds) throw new Error("macOS didn't say when it started.");

  return seconds;
};

// What the router said, or why it said nothing.
const askRouter = async (fetcher: PeerFetch, router: string) => {
  try {
    return `HTTP ${(await knock(fetcher, `http://${router}`, KNOCK_MS)).status}`;
  } catch (error) {
    return unreachableReason(error);
  }
};

const restartOnce = async (options: LocalNetworkOptions, router: string) => {
  const marker = join(options.root, MARKER);
  const boot = await (options.boot ?? bootTime)();

  // No marker yet is a boot that hasn't restarted it.
  const restarted = await Bun.file(marker)
    .text()
    .catch(() => undefined);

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

/**
 * Asks the router every so often until the network is up, then once it answers or doesn't, stops.
 * Refused twice in a row, it restarts the backend, once a boot.
 */
export const watchLocalNetwork = async (options: LocalNetworkOptions) => {
  const gateway = options.gateway ?? macGateway;
  const fetcher = options.fetcher ?? fetch;
  const until = Date.now() + (options.watchMs ?? WATCH_MS);
  let refusals = 0;

  while (Date.now() < until) {
    await Bun.sleep(options.checkMs ?? CHECK_MS);

    const router = await gateway();

    if (!router) continue;

    const answer = await askRouter(fetcher, router);

    if (answer !== REFUSED) {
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
export const watchLocalNetworkAfterLogin = async () => {
  const launch = daemonLaunch();

  if (process.platform !== 'darwin' || !launch || !startedByLoginAgent()) return;

  await watchLocalNetwork({ root: launch.root });
};
