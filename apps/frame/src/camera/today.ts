import { FrameCameraTodaySchema } from '@visor/frame-shared/wire/camera';
import type {
  FrameCameraChange,
  FrameCameraInfo,
  FrameCameraToday,
} from '@visor/frame-shared/wire/camera';
import { framePath } from '@visor/frame-shared/wire/frame';
import type { FrameLayout } from '@visor/frame-shared/wire/frame';

import { sendJson } from '../data/api';
import { read } from '../data/read';

export const ringsOnFrame = (layout: FrameLayout, camera: string) =>
  layout.tabs
    .flatMap((tab) => tab.pages.flatMap((page) => page.cards))
    .some((card) => card.kind === 'camera' && card.entity === camera && card.ring !== false);

export const quietUntil = (info: FrameCameraInfo | undefined, now: number) => {
  const until = info?.quiet ? Date.parse(info.quiet) : Number.NaN;

  return Number.isNaN(until) || until <= now ? undefined : new Date(until);
};

export const EVENT_NAMES = { ring: 'Someone rang', motion: 'Motion' } as const;

export const fetchCameraToday = (camera: string, signal: AbortSignal): Promise<FrameCameraToday> =>
  read(framePath('cameraToday', { entity: camera }), FrameCameraTodaySchema, signal);

export const changeCamera = (camera: string, change: FrameCameraChange) =>
  sendJson(framePath('cameraSettings', { entity: camera }), change);
