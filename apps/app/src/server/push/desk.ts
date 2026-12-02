import { createPromiseCache } from '~/server/cache/promises';
import { capture } from '~/server/processes/capture';

// oxlint-disable-next-line visor/comments
// The owner's choice: input on a Mac within this long means they're at it, whatever app is in front.
export const DESK_IDLE_MS = 5 * 60_000;

const REX_BUNDLE = 'com.superlogical.rex';

const LOOK_MS = 5000;
const COMMAND_MS = 2000;

export type DeskLook = { active: boolean; rex: boolean };

export const AWAY: DeskLook = { active: false, rex: false };

export type DeskTool = (command: readonly string[]) => Promise<string | undefined>;

export type Desk = () => Promise<DeskLook>;

// oxlint-disable-next-line visor/comments
// IOHIDSystem counts nanoseconds since the last keyboard, mouse or trackpad input.
const idleMs = (ioreg: string) => {
  const nanoseconds = /"HIDIdleTime" = (\d+)/.exec(ioreg)?.[1];

  return nanoseconds === undefined ? undefined : Number(BigInt(nanoseconds) / 1_000_000n);
};

// oxlint-disable-next-line visor/comments
// Neither ioreg nor lsappinfo needs a permission macOS asks the owner for. lsappinfo find prints
// the running app's ASN, and nothing when it isn't running.
const look = async (run: DeskTool): Promise<DeskLook> => {
  const idle = idleMs(
    (await run(['/usr/sbin/ioreg', '-c', 'IOHIDSystem', '-d', '4', '-r', '-k', 'HIDIdleTime'])) ??
      '',
  );

  if (idle === undefined || idle >= DESK_IDLE_MS) return AWAY;

  const rex = await run(['/usr/bin/lsappinfo', 'find', `bundleid=${REX_BUNDLE}`]);

  return { active: true, rex: Boolean(rex?.includes('ASN:')) };
};

export const createDesk = (run: DeskTool, now = Date.now): Desk => {
  const looks = createPromiseCache<undefined, DeskLook>({ ttlMs: LOOK_MS, cacheErrors: true, now });

  return () => looks.read(undefined, () => look(run).catch(() => AWAY));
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
  platform === 'darwin' ? createDesk(runTool) : async () => AWAY;
