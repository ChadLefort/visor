/**
 * What a frame says of its app on its stream: the version, its build and signer, and the SHA-256 of
 * the certificate authorities it trusts.
 */
export type FrameAppReport = {
  app?: string;
  build?: number;
  signer?: string;
  authorities?: string[];
};

type Presence = FrameAppReport & { streams: number; showing?: string };

const appOf = ({ app, build, signer, authorities }: FrameAppReport): FrameAppReport => ({
  ...(app ? { app } : {}),
  ...(build !== undefined ? { build } : {}),
  ...(signer ? { signer } : {}),
  ...(authorities ? { authorities } : {}),
});

/**
 * Which paired frames are online, kept in memory: a frame is online while it has a stream open,
 * and says which screen it shows as that changes. Nothing here outlives Visor.
 */
export const createFramePresence = () => {
  const frames = new Map<string, Presence>();

  return {
    /**
     * A stream opened, with what the frame said of its app; the returned function closes it. A
     * stream that doesn't say its version (the web version, or an older app) keeps the one known,
     * but its build, signer and authorities are only ever this stream's: only the native app can take an update.
     */
    open: (id: string, report: FrameAppReport = {}) => {
      const current = frames.get(id);
      const app = report.app ?? current?.app;
      const known = appOf({ ...report, ...(app ? { app } : {}) });

      frames.set(id, {
        ...(current?.showing ? { showing: current.showing } : {}),
        ...known,
        streams: (current?.streams ?? 0) + 1,
      });

      return () => {
        const open = frames.get(id);

        if (!open) return;

        if (open.streams > 1) frames.set(id, { ...open, streams: open.streams - 1 });
        else frames.set(id, { ...appOf(open), streams: 0 });
      };
    },
    show: (id: string, screen: string) => {
      const current = frames.get(id);

      if (current?.streams) frames.set(id, { ...current, showing: screen });
    },
    /** Online, its app and its screen; the app stays known after it goes offline. */
    of: (id: string) => {
      const current = frames.get(id);
      const online = Boolean(current?.streams);

      return {
        online,
        ...appOf(current ?? {}),
        ...(online && current?.showing ? { showing: current.showing } : {}),
      };
    },
    forget: (id: string) => frames.delete(id),
  };
};

export type FramePresence = ReturnType<typeof createFramePresence>;
