import {
  FRAME_API_PATH,
  type FrameForecast,
  FrameForecastSchema,
  type FrameHistory,
  FrameHistorySchema,
  type FrameHome,
  FrameHomeSchema,
  type FramePhotos,
  FramePhotosSchema,
  type FrameToday,
  FrameTodaySchema,
} from '@visor/shared/frame';
import { type FrameServers, FrameServersSchema } from '@visor/shared/frame-servers';
import { useEffect, useState } from 'react';
import * as z from 'zod/mini';

import { keepOpen } from '@/web/data/event-stream';

/** What the frame shows now, from its own stream, for the editor's previews. */
export type FrameLive = {
  today?: FrameToday;
  home?: FrameHome;
  weather?: FrameForecast;
  history?: FrameHistory;
  photos?: FramePhotos;
  servers?: FrameServers;
};

const SECTIONS = {
  today: FrameTodaySchema,
  home: FrameHomeSchema,
  weather: FrameForecastSchema,
  history: FrameHistorySchema,
  photos: FramePhotosSchema,
  servers: FrameServersSchema,
} as const;

type Section = keyof typeof SECTIONS;

const NAMES: Section[] = ['today', 'home', 'weather', 'history', 'photos', 'servers'];

// The frame's stream names a ping about every 30 seconds, so quiet for longer than that is dead.
const STALE_MS = 45_000;

const read = (section: Section, data: string) => {
  try {
    const parsed = z.safeParse(SECTIONS[section], JSON.parse(data));

    return parsed.success ? parsed.data : undefined;
  } catch {
    // A section that isn't JSON leaves the previews' sample values in place.
    return undefined;
  }
};

/**
 * The frame's stream while the layout editor is open, read with the owner's session, so previews
 * show the real thermostat, graphs, events and to-dos. It closes when the editor does.
 */
export const useFrameStream = () => {
  const [live, setLive] = useState<FrameLive>({});

  useEffect(
    () =>
      keepOpen(
        `${FRAME_API_PATH}/stream`,
        NAMES.map((section) => [
          section,
          (event) => {
            const value = event instanceof MessageEvent && read(section, String(event.data));

            if (value) setLive((current) => ({ ...current, [section]: value }));
          },
        ]),
        // Each connection sends every section again, so there's nothing to catch up on.
        { onOpen: () => undefined, staleMs: STALE_MS },
      ),
    [],
  );

  return live;
};

/** The album's first photo, which previews of the idle screen draw behind its cards. */
export const firstPhoto = (live: FrameLive) => {
  const [first] = live.photos?.photos ?? [];

  return first && `${FRAME_API_PATH}/photos/${encodeURIComponent(first.id)}`;
};
