import type { FrameLayout } from '@visor/shared/frame';
import { type FrameCameras, type FrameRing, FrameRingSchema } from '@visor/shared/frame-camera';
import type { FrameIconName } from '@visor/shared/frame-icons';

/** A ring as the frame heard it: Visor's, plus when this frame got it. */
export type HeardRing = FrameRing & { heard: number };

/** How long the doorbell's view fills the frame unless someone taps it away. */
export const RING_MS = 60_000;

/** A `ring` event's data, checked; undefined when it isn't one. */
export const parseRing = (data: string): FrameRing | undefined => {
  try {
    const parsed = FrameRingSchema.safeParse(JSON.parse(data));

    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
};

/**
 * A camera's name and icon on the frame: its card's own, else Home Assistant's name and the video
 * icon.
 */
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

/** The last ring or motion a camera saw, newest first, for a small card's line. */
export const lastEvent = (info: FrameCameras[number] | undefined) => {
  const ring = info?.ring ? Date.parse(info.ring) : Number.NaN;
  const motion = info?.motion ? Date.parse(info.motion) : Number.NaN;

  if (Number.isNaN(ring) && Number.isNaN(motion)) return undefined;

  return Number.isNaN(motion) || ring >= motion
    ? { kind: 'ring' as const, at: new Date(ring) }
    : { kind: 'motion' as const, at: new Date(motion) };
};
