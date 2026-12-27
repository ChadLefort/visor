import { getLogger } from '@logtape/logtape';

import { openCdp } from './cdp';
import type { Cdp, CdpTargetHandle } from './cdp';

const logger = getLogger(['visor', 'browser', 'awake']);

// oxlint-disable-next-line visor/comments -- why it is held between steps rather than set for each
/** Menus close when their page loses focus, so one script's steps share a single waking. */
const HELD_MS = 10_000;

type Held = { cdp: Promise<Cdp>; timer: ReturnType<typeof setTimeout> };

const held = new Map<string, Held>();
const letting = new Map<string, Promise<void>>();

const focus = (cdp: Cdp, enabled: boolean) =>
  cdp.send('Emulation.setFocusEmulationEnabled', { enabled });

const letGo = async (waking: Promise<Cdp>) => {
  try {
    const cdp = await waking;

    // oxlint-disable-next-line visor/comments -- DevTools sessions are shared in the Mac app
    // The Mac app's pages share one session, which would otherwise keep this on.
    await focus(cdp, false).finally(() => cdp.close());
  } catch (error) {
    logger.debug('A page closed before it could go back to sleep: {error}', { error });
  }
};

const release = (pageId: string) => {
  const entry = held.get(pageId);

  if (!entry) return;

  held.delete(pageId);

  const gone = letGo(entry.cdp).finally(() => {
    if (letting.get(pageId) === gone) letting.delete(pageId);
  });

  letting.set(pageId, gone);
};

const wake = async (pageId: string, target: CdpTargetHandle) => {
  await letting.get(pageId);

  const cdp = await openCdp(target, new AbortController().signal);

  try {
    await focus(cdp, true);
  } catch (error) {
    cdp.close();

    throw error;
  }

  return cdp;
};

export const isAwake = (pageId: string) => held.has(pageId);

export const keepAwake = async (pageId: string, target: CdpTargetHandle) => {
  const known = held.get(pageId);
  const timer = setTimeout(() => release(pageId), HELD_MS);

  timer.unref();

  if (known) {
    clearTimeout(known.timer);
    known.timer = timer;
    await known.cdp;

    return;
  }

  const entry = { cdp: wake(pageId, target), timer };

  const forget = () => {
    clearTimeout(entry.timer);

    if (held.get(pageId) === entry) held.delete(pageId);
  };

  held.set(pageId, entry);

  try {
    (await entry.cdp).onClose(forget);
  } catch (error) {
    forget();

    throw error;
  }
};
