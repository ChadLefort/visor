import { type FrameLayout, framePath } from '@visor/shared/frame';
import {
  type FrameCameraChange,
  type FrameCameraInfo,
  type FrameCameraToday,
  FrameCameraTodaySchema,
} from '@visor/shared/frame-camera';

import { post } from '../data/api';
import { read } from '../data/read';

/**
 * Whether a camera's doorbell fills the frame when it rings: yes while any of its cards wants
 * it, as Visor decides, and yes when a card doesn't say.
 */
export const ringsOnFrame = (layout: FrameLayout, camera: string) =>
  layout.tabs
    .flatMap((tab) => tab.pages.flatMap((page) => page.cards))
    .some((card) => card.kind === 'camera' && card.entity === camera && card.ring !== false);

/** Until when its doorbell stays quiet, while it still does. */
export const quietUntil = (info: FrameCameraInfo | undefined, now: number) => {
  const until = info?.quiet ? Date.parse(info.quiet) : Number.NaN;

  return Number.isNaN(until) || until <= now ? undefined : new Date(until);
};

/** What the camera saw, as a row of today's list says it. */
export const EVENT_NAMES = { ring: 'Someone rang', motion: 'Motion' } as const;

/** A camera card's camera's rings and motion today. */
export const fetchCameraToday = (camera: string, signal: AbortSignal): Promise<FrameCameraToday> =>
  read(framePath('cameraToday', { entity: camera }), FrameCameraTodaySchema, signal);

/** Changes a camera's doorbell: whether it fills the frame, or Quiet rings. */
export const changeCamera = (camera: string, change: FrameCameraChange) =>
  post(framePath('cameraSettings', { entity: camera }), change);
