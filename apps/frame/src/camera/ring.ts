import type { FrameIconName } from '@visor/frame-shared/icons/icons';
import { FrameRingSchema } from '@visor/frame-shared/wire/camera';
import type { FrameCameras, FrameRing } from '@visor/frame-shared/wire/camera';
import type { FrameLayout } from '@visor/frame-shared/wire/frame';

export type HeardRing = FrameRing & { heard: number };

export const RING_MS = 60_000;

export const parseRing = (data: string): FrameRing | undefined => {
  try {
    const parsed = FrameRingSchema.safeParse(JSON.parse(data));

    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
};

export const cameraLabel = (
  camera: string,
  layout: FrameLayout,
  cameras: FrameCameras | undefined,
): { title: string; icon: FrameIconName } => {
  const card = layout.tabs
    .flatMap((tab) => tab.pages.flatMap((page) => page.cards))
    .find((entry) => entry.kind === 'camera' && entry.entity === camera);

  return {
    title: card?.title ?? cameras?.find(({ id }) => id === camera)?.name ?? 'Front door',
    icon: card?.icon ?? 'video',
  };
};

export const lastEvent = (info: FrameCameras[number] | undefined) => {
  const ring = info?.ring ? Date.parse(info.ring) : Number.NaN;
  const motion = info?.motion ? Date.parse(info.motion) : Number.NaN;

  if (Number.isNaN(ring) && Number.isNaN(motion)) return undefined;

  return Number.isNaN(motion) || ring >= motion
    ? { kind: 'ring' as const, at: new Date(ring) }
    : { kind: 'motion' as const, at: new Date(motion) };
};
