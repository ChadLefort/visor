import { getLogger } from '@logtape/logtape';

import { actOnVm, renewVmLogins } from '~/server/vms/vm-cli';

const logger = getLogger(['visor', 'vm-visors']);

const LOOK_MS = 60 * 60_000;
const LAUNCH_AGAIN_MS = 24 * LOOK_MS;

export type Launching = {
  busy: (vm: string) => Promise<boolean>;
  signal: AbortSignal;
  launch?: (vm: string, signal: AbortSignal) => Promise<unknown>;
};

const launchWithLogins = async (vm: string, signal: AbortSignal) => {
  await actOnVm('start', vm, { signal });
  await renewVmLogins(vm, signal);
};

// oxlint-disable-next-line visor/comments -- what devvm does only at a launch, and ssh isn't one
/**
 * Launches a running VM again unless work is under way there. Only a launch renews the certificates
 * that registry logins and a GitHub secret need, which last at least 30 days, and gives a VM a login
 * made since. Giving it the owner's registry logins is a launch too. It leaves the VM and its ssh connections up, but at times starts devvm's proxy again,
 * which cuts what the VM has open through it, such as a download.
 */
export const launchIdle = async (
  vm: string,
  { busy, signal, launch = launchWithLogins }: Launching,
) => {
  try {
    if (await busy(vm)) return false;

    await launch(vm, signal);

    return true;
  } catch (error) {
    if (!signal.aborted) {
      logger.warning('Couldn’t launch the running VM at {vm} again: {error}', { vm, error });
    }

    return false;
  }
};

export const keepLaunched = async (
  vm: string,
  {
    pause,
    ...launching
  }: Launching & { pause: (ms: number, signal: AbortSignal) => Promise<void> },
) => {
  const { signal } = launching;
  let due = Date.now() + LAUNCH_AGAIN_MS;

  while (!signal.aborted) {
    await pause(LOOK_MS, signal);

    if (signal.aborted || Date.now() < due) continue;

    if (await launchIdle(vm, launching)) due = Date.now() + LAUNCH_AGAIN_MS;
  }
};
