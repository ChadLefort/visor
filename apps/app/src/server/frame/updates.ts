import type {
  FrameUpdatePush,
  FrameUpdateReport,
  FrameUpdateStatus,
} from '@visor/shared/frame-update';

type Listener = (push: FrameUpdatePush) => void;

/**
 * Updates of the frame's app on their way to each paired frame, kept in memory: who hears an
 * update (each of a frame's open streams), and where the last one sent to it stands, from its own
 * reports. Nothing here outlives Visor; a frame that was mid-update reconnects and says its build.
 */
export const createFrameUpdates = (now: () => number) => {
  const listeners = new Map<string, Set<Listener>>();
  const statuses = new Map<string, FrameUpdateStatus>();
  // The build each frame ran when Visor sent its update.
  const from = new Map<string, number | undefined>();

  const at = () => new Date(now()).toISOString();

  return {
    /** A frame's stream hears updates sent to that frame from now on; the result stops it. */
    listen: (device: string, listener: Listener) => {
      const open = listeners.get(device) ?? new Set();

      listeners.set(device, open.add(listener));

      return () => {
        open.delete(listener);

        if (!open.size) listeners.delete(device);
      };
    },
    /** Offers the frame, now on `build`, an update on its open streams; false when it has none. */
    send: (device: string, push: FrameUpdatePush, build: number | undefined) => {
      const open = listeners.get(device);

      if (!open?.size) return false;

      from.set(device, build);

      statuses.set(device, {
        versionCode: push.versionCode,
        versionName: push.versionName,
        state: 'sent',
        at: at(),
      });

      for (const listener of open) listener(push);

      return true;
    },
    /**
     * What the frame says of the update Visor sent it; a report of another version is ignored. A
     * failure wins over an install guessed from a reinstall's reconnect, since the old app, which
     * reports it, would be gone after a real one.
     */
    report: (device: string, report: FrameUpdateReport) => {
      const current = statuses.get(device);
      const failed = report.state === 'failed' || report.state === 'blocked';

      if (!current || current.versionCode !== report.versionCode) return;

      if (current.state === 'installed' && !failed) return;

      statuses.set(device, {
        versionCode: current.versionCode,
        versionName: current.versionName,
        state: report.state,
        ...(report.reason ? { reason: report.reason } : {}),
        at: at(),
      });
    },
    /**
     * The frame connected with this build. It's installed once the frame runs a newer build than it
     * did, or, for a reinstall of the same, when it comes back after Android's install began.
     */
    built: (device: string, build: number) => {
      const current = statuses.get(device);
      const before = from.get(device);

      if (!current || current.state === 'installed' || build < current.versionCode) return;

      const reinstalled = current.state === 'waiting' || current.state === 'installing';

      if (before !== undefined && build <= before && !reinstalled) return;

      const { reason: _, ...rest } = current;

      statuses.set(device, { ...rest, state: 'installed', at: at() });
    },
    of: (device: string) => statuses.get(device),
    forget: (device: string) => {
      statuses.delete(device);
      from.delete(device);
      listeners.delete(device);
    },
  };
};

export type FrameUpdates = ReturnType<typeof createFrameUpdates>;
