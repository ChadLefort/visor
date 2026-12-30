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

export const createFramePresence = () => {
  const frames = new Map<string, Presence>();

  return {
    // oxlint-disable-next-line visor/comments -- the web version names no version, so the one known stays; only the native app takes updates, so its build, signer and authorities are this stream's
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
