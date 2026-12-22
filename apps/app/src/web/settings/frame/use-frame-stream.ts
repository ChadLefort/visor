import {
  FRAME_API_PATH,
  FRAME_SERVERS_EVENT,
  FRAME_STREAM,
  FrameStreamSchemas,
} from '@visor/frame-shared/wire/frame';
import type {
  FrameForecast,
  FrameHistory,
  FrameHome,
  FramePhotos,
  FrameToday,
} from '@visor/frame-shared/wire/frame';
import { FrameServersSchema } from '@visor/frame-shared/wire/servers';
import type { FrameServers } from '@visor/frame-shared/wire/servers';
import { useEffect, useState } from 'react';
import * as z from 'zod/mini';

import { keepOpen } from '~/web/data/event-stream';

export type FrameLive = {
  today?: FrameToday;
  home?: FrameHome;
  weather?: FrameForecast;
  history?: FrameHistory;
  photos?: FramePhotos;
  servers?: FrameServers;
};

const SECTIONS = { ...FrameStreamSchemas, [FRAME_SERVERS_EVENT]: FrameServersSchema } as const;

type Section = keyof FrameLive;

const NAMES: Section[] = ['today', 'home', 'weather', 'history', 'photos', 'servers'];

const read = (section: Section, data: string) => {
  try {
    const parsed = z.safeParse(SECTIONS[section], JSON.parse(data));

    return parsed.success ? parsed.data : undefined;
  } catch {
    // A section that isn't JSON leaves the previews' sample values in place.
    return undefined;
  }
};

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
        { onOpen: () => undefined, staleMs: FRAME_STREAM.silenceMs },
      ),
    [],
  );

  return live;
};

export const firstPhoto = (live: FrameLive) => {
  const [first] = live.photos?.photos ?? [];

  return first && `${FRAME_API_PATH}/photos/${encodeURIComponent(first.id)}`;
};
