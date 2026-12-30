import { humanize } from '@visor/frame-shared/devices/entity-text';
import { whenText } from '@visor/frame-shared/devices/format';
import type { FrameIconName } from '@visor/frame-shared/icons/icons';
import type { FrameCameras, FrameRing } from '@visor/frame-shared/wire/camera';
import type { FrameLayout } from '@visor/frame-shared/wire/frame';

export type HeardRing = FrameRing & { heard: number };

const cameraCard = (layout: FrameLayout, camera: string) =>
  layout.tabs
    .flatMap((tab) => tab.pages.flatMap((page) => page.cards))
    .find((entry) => entry.kind === 'camera' && entry.entity === camera);

export const cameraName = (camera: string, cameras: FrameCameras | undefined) =>
  cameras?.find(({ id }) => id === camera)?.name ?? humanize(camera.replace('camera.', ''));

export const cameraLabel = (
  camera: string,
  layout: FrameLayout,
  cameras: FrameCameras | undefined,
): { title: string; icon: FrameIconName } => {
  const card = cameraCard(layout, camera);

  return {
    title: card?.title ?? cameraName(camera, cameras),
    icon: card?.icon ?? 'video',
  };
};

const lastEvent = (info: FrameCameras[number] | undefined) => {
  const ring = info?.ring ? Date.parse(info.ring) : Number.NaN;
  const motion = info?.motion ? Date.parse(info.motion) : Number.NaN;

  if (Number.isNaN(ring) && Number.isNaN(motion)) return undefined;

  return Number.isNaN(motion) || ring >= motion
    ? { kind: 'ring' as const, at: new Date(ring) }
    : { kind: 'motion' as const, at: new Date(motion) };
};

export const lastEventText = (info: FrameCameras[number] | undefined, now: Date) => {
  const event = lastEvent(info);

  return event
    ? `${event.kind === 'ring' ? 'Rang' : 'Motion'} ${whenText(event.at, now)}`
    : 'Nothing yet';
};

export const FRAME_CAMERA_EVENT_CASES: readonly {
  ring?: string;
  motion?: string;
  now: string;
  shows: string;
}[] = [
  { now: '2026-11-12T20:00:00', shows: 'Nothing yet' },
  { ring: '2026-11-12T19:05:00', now: '2026-11-12T20:00:00', shows: 'Rang 7:05' },
  { motion: '2026-11-11T08:30:00', now: '2026-11-12T20:00:00', shows: 'Motion Nov 11 8:30 AM' },
  {
    ring: '2026-11-12T19:05:00',
    motion: '2026-11-12T19:30:00',
    now: '2026-11-12T20:00:00',
    shows: 'Motion 7:30',
  },
  {
    ring: '2026-11-12T19:30:00',
    motion: '2026-11-12T19:30:00',
    now: '2026-11-12T20:00:00',
    shows: 'Rang 7:30',
  },
];
