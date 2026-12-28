import { releaseOf } from '@visor/shared/build/build-version';
import type { BackendStatus } from '@visor/shared/link/link';

const LOOK_EVERY_MS = 2000;

// oxlint-disable-next-line visor/comments -- the Windows app unpacks its Linux build after its own installer ran
/** How long a linked machine may be away while it changes versions. */
const AWAY_MS = 15 * 60_000;

const LONGEST_MS = 75 * 60_000;

export type LinkedMachines = {
  peerStatus: (url: string) => Promise<BackendStatus>;
  updateBackend: (url: string) => Promise<BackendStatus>;
};

type LinkedUpdate = LinkedMachines & {
  url: string;
  fail: (reason: string) => void;
  pause: (ms: number) => Promise<void>;
};

const read = ({ peerStatus, url }: Pick<LinkedUpdate, 'peerStatus' | 'url'>) =>
  peerStatus(url).catch(() => undefined);

const settled = async (machine: LinkedUpdate) => {
  const started = performance.now();
  let heard = started;

  while (performance.now() - heard < AWAY_MS && performance.now() - started < LONGEST_MS) {
    await machine.pause(LOOK_EVERY_MS);

    const status = await read(machine);

    if (!status) continue;

    if (status.error || (!status.restarting && status.update?.state !== 'updating')) return status;

    heard = performance.now();
  }

  return undefined;
};

const asked = async (machine: LinkedUpdate) => {
  try {
    await machine.updateBackend(machine.url);

    return true;
  } catch (error) {
    const status = await read(machine);

    // oxlint-disable-next-line visor/comments -- the network can lose the answer to a request that arrived
    if (status?.restarting || status?.update?.state === 'updating') return true;

    machine.fail(`Couldn’t update: ${error instanceof Error ? error.message : String(error)}`);

    return false;
  }
};

export const updateLinked = async (machine: LinkedUpdate) => {
  const { fail } = machine;
  const before = await read(machine);

  if (!before) {
    fail('Not reachable, so it wasn’t updated');

    return true;
  }

  const state = before.update?.state;

  if (state !== 'updating' && (state !== 'ready' || !(await asked(machine)))) return true;

  const after = await settled(machine);

  if (!after) {
    fail('It didn’t finish the update. Look at Visor on that computer');

    return false;
  }

  if (
    releaseOf(after.build) === releaseOf(before.build) &&
    after.bootId !== before.bootId &&
    !after.update?.error
  ) {
    fail('It started again without the update. Look at Visor on that computer');
  }

  return true;
};
