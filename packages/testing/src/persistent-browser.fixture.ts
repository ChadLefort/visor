import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type BrowserContext, chromium } from '@playwright/test';

type LaunchOptions = NonNullable<Parameters<typeof chromium.launchPersistentContext>[1]>;

/**
 * How long a persistent browser gets to close before it's killed. Playwright's own close waits 30
 * seconds before it kills, as long as a test's whole teardown may take, so its kill never comes.
 */
const CLOSE_GRACE_MS = 5_000;

export type PersistentBrowser = {
  context: BrowserContext;
  /** The browser's process, which leads its helpers' process group. */
  pid: number;
  /** Closes it, and kills it and its helpers if it hasn't closed within `grace` ms. */
  close: (grace?: number) => Promise<void>;
};

// The browser's own process, as Chromium names it.
const browserPid = async (context: BrowserContext) => {
  const browser = context.browser();

  if (!browser) throw new Error('Playwright gave the persistent context no browser.');

  const session = await browser.newBrowserCDPSession();

  try {
    const { processInfo } = await session.send('SystemInfo.getProcessInfo');
    const pid = processInfo.find(({ type }) => type === 'browser')?.id;

    if (!pid) throw new Error('Chromium named no browser process.');

    return pid;
  } finally {
    await session.detach();
  }
};

const settlesWithin = async (promise: Promise<unknown>, ms: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });

  try {
    return await Promise.race([promise.then(() => true), late]);
  } finally {
    clearTimeout(timer);
  }
};

const kill = (pid: number) => {
  try {
    // Playwright starts the browser as the leader of a process group of its own.
    process.kill(-pid, 'SIGKILL');
  } catch {
    // Already gone.
  }
};

/**
 * A persistent context in a profile of its own, as an extension needs, whose `close` is bounded: a
 * browser that hangs on its way out is killed after a short grace rather than holding the test's
 * teardown past its timeout.
 */
export const launchPersistentBrowser = async (
  options: LaunchOptions,
): Promise<PersistentBrowser> => {
  const profile = await mkdtemp(join(tmpdir(), 'visor-persistent-browser-'));
  const removeProfile = () => rm(profile, { recursive: true, force: true });

  const context = await chromium
    .launchPersistentContext(profile, options)
    .catch(async (error: unknown) => {
      await removeProfile();
      throw error;
    });

  // Without it, a browser that hangs on close couldn't be killed, so the launch fails instead.
  const pid = await browserPid(context).catch(async (error: unknown) => {
    await context.close();
    await removeProfile();
    throw error;
  });

  return {
    context,
    pid,
    close: async (grace = CLOSE_GRACE_MS) => {
      try {
        const closing = context.close();

        if (!(await settlesWithin(closing, grace))) {
          console.warn(`Chromium (pid ${pid}) didn't close within ${grace} ms, so it was killed.`);
          kill(pid);

          // Killed, it closes as a crashed browser does, which Playwright reports as an error.
          await closing.catch(() => {});
        }
      } finally {
        await removeProfile();
      }
    },
  };
};
