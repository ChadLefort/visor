import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { chromium } from '@playwright/test';
import type { BrowserContext } from '@playwright/test';

type LaunchOptions = NonNullable<Parameters<typeof chromium.launchPersistentContext>[1]>;

// Playwright's close waits 30 s before killing, which exceeds test teardown.
const CLOSE_GRACE_MS = 5000;

export type PersistentBrowser = {
  context: BrowserContext;
  pid: number;
  close: (grace?: number) => Promise<void>;
};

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
