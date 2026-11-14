/** What a paired frame is doing now: whether a stream is open, its app's version, its screen. */
type Presence = { streams: number; app?: string; showing?: string };

/**
 * Which paired frames are online, kept in memory: a frame is online while it has a stream open,
 * and says which screen it shows as that changes. Nothing here outlives Visor.
 */
export const createFramePresence = () => {
  const frames = new Map<string, Presence>();

  return {
    /** A stream opened; the returned function closes it. */
    open: (id: string, app: string | undefined) => {
      const current = frames.get(id);

      frames.set(id, {
        ...current,
        streams: (current?.streams ?? 0) + 1,
        ...(app ? { app } : {}),
      });

      return () => {
        const open = frames.get(id);

        if (!open) return;

        if (open.streams > 1) frames.set(id, { ...open, streams: open.streams - 1 });
        else frames.set(id, { ...(open.app ? { app: open.app } : {}), streams: 0 });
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
        ...(current?.app ? { app: current.app } : {}),
        ...(online && current?.showing ? { showing: current.showing } : {}),
      };
    },
    forget: (id: string) => frames.delete(id),
  };
};

export type FramePresence = ReturnType<typeof createFramePresence>;
