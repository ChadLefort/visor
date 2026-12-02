import { BUNDLE_ID } from '@visor/shared/desktop-runtime';
import type { DeskApp } from '@visor/shared/push';

import { createPromiseCache } from '~/server/cache/promises';
import { capture } from '~/server/processes/capture';

// oxlint-disable-next-line visor/comments
// The owner's choice: input within this long, with Visor or Rex in front, means they're at the desk.
export const DESK_IDLE_MS = 5 * 60_000;

const DESK_APPS = new Map<string, DeskApp>([
  [BUNDLE_ID, 'Visor'],
  ['com.superlogical.rex', 'Rex'],
]);

const LOOK_MS = 5000;
const COMMAND_MS = 2000;

export type DeskTool = (command: readonly string[]) => Promise<string | undefined>;

export type Desk = () => Promise<DeskApp | undefined>;

const frontmostBundle = (info: string) => /\bbundleID="([^"]+)"/.exec(info)?.[1];

// oxlint-disable-next-line visor/comments
// IOHIDSystem counts nanoseconds since the last keyboard, mouse or trackpad input.
const idleMs = (ioreg: string) => {
  const nanoseconds = /"HIDIdleTime" = (\d+)/.exec(ioreg)?.[1];

  return nanoseconds === undefined ? undefined : Number(BigInt(nanoseconds) / 1_000_000n);
};

// oxlint-disable-next-line visor/comments
// Neither lsappinfo nor ioreg needs a permission macOS asks the owner for.
const look = async (run: DeskTool) => {
  const front = (await run(['/usr/bin/lsappinfo', 'front']))?.trim();

  if (!front) return undefined;

  const app = DESK_APPS.get(
    frontmostBundle((await run(['/usr/bin/lsappinfo', 'info', front])) ?? '') ?? '',
  );

  if (!app) return undefined;

  const idle = idleMs(
    (await run(['/usr/sbin/ioreg', '-c', 'IOHIDSystem', '-d', '4', '-r', '-k', 'HIDIdleTime'])) ??
      '',
  );

  return idle !== undefined && idle < DESK_IDLE_MS ? app : undefined;
};

export const createDesk = (run: DeskTool, now = Date.now): Desk => {
  const looks = createPromiseCache<undefined, DeskApp | undefined>({
    ttlMs: LOOK_MS,
    cacheErrors: true,
    now,
  });

  return () => looks.read(undefined, () => look(run).catch(() => undefined));
};

const runTool: DeskTool = async (command) => {
  const result = await capture(command, {
    env: { PATH: '/usr/bin:/bin:/usr/sbin', LC_ALL: 'C' },
    timeout: COMMAND_MS,
    maxBuffer: 65_536,
    stderr: 'ignore',
  });

  return result.ok ? result.stdout : undefined;
};

export const hostDesk = (platform: NodeJS.Platform = process.platform): Desk =>
  platform === 'darwin' ? createDesk(runTool) : async () => undefined;
