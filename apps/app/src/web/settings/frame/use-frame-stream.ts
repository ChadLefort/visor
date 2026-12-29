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

import { jsonEvent, keepOpen } from '~/web/data/event-stream';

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

export const useFrameStream = () => {
  const [live, setLive] = useState<FrameLive>({});

  useEffect(
    () =>
      keepOpen(
        `${FRAME_API_PATH}/stream`,
        NAMES.map((section) => [
          section,
          jsonEvent<FrameLive[Section]>(SECTIONS[section], (value) =>
            setLive((current) => ({ ...current, [section]: value })),
          ),
        ]),
        { staleMs: FRAME_STREAM.silenceMs },
      ),
    [],
  );

  return live;
};

export const firstPhoto = (live: FrameLive) => {
  const [first] = live.photos?.photos ?? [];

  return first && `${FRAME_API_PATH}/photos/${encodeURIComponent(first.id)}`;
};
