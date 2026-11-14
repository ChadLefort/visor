import {
  DEFAULT_FRAME_LAYOUT,
  FRAME_BRIGHTNESS_DEFAULT,
  FRAME_NIGHT_DEFAULT,
  FRAME_PHOTO_SECONDS,
  type FrameBrightness,
  FrameBrightnessSchema,
  type FrameCard,
  type FrameLayout,
  FrameLayoutSchema,
  type FrameNight,
  FrameNightSchema,
  type FramePhotoOrder,
  FramePhotoOrderSchema,
  type FramePhotoSource,
  FramePhotoSourceSchema,
  type FrameSettingsUpdate,
} from '@visor/shared/frame';
import type { FrameIconName } from '@visor/shared/frame-icons';
import { pinnedEntities, tabCards, tidyLayout } from '@visor/shared/frame-layout';
import { WorkflowControlError } from '@visor/shared/responses';
import * as z from 'zod';
import * as mini from 'zod/mini';

import type { SecretRow } from '@/server/database/secret-rows';
import { serialize } from '@/server/runtime/serialize';

/** What the owner chose for the frame: its photos and their timing, night, brightness and the layout. */
export type FrameSettings = {
  photoSeconds: number;
  photoOrder: FramePhotoOrder;
  night: FrameNight;
  brightness: FrameBrightness;
  source?: FramePhotoSource;
  layout: FrameLayout;
};

const DEFAULTS: FrameSettings = {
  photoSeconds: FRAME_PHOTO_SECONDS.default,
  photoOrder: 'album',
  night: FRAME_NIGHT_DEFAULT,
  brightness: FRAME_BRIGHTNESS_DEFAULT,
  layout: structuredClone(DEFAULT_FRAME_LAYOUT),
};

const StoredSchema = z.strictObject({
  photoSeconds: z.number().int().min(FRAME_PHOTO_SECONDS.min).max(FRAME_PHOTO_SECONDS.max),
  night: FrameNightSchema,
  // A record saved before brightness could be chosen keeps the frame's own by day.
  brightness: z.unknown().optional(),
  source: z.unknown().optional(),
  // A record saved before Recent photos named only its album, which reads as that album's source.
  album: z.string().min(1).max(200).optional(),
  // A record saved before the order could be chosen reads as the album's own order.
  photoOrder: z.optional(FramePhotoOrderSchema),
  layout: z.unknown().optional(),
});

const unreadable = () =>
  new WorkflowControlError('unavailable', 'Frame settings could not be read.');

// A part of the record kept as it was sent, read by its own schema; undefined when left out.
const part = <S extends mini.ZodMiniType>(schema: S, value: unknown) => {
  if (value === undefined) return undefined;

  const parsed = mini.safeParse(schema, value);

  if (!parsed.success) throw unreadable();

  return parsed.data;
};

// A saved record, with what it leaves out at its default.
const parseStored = (stored: unknown): FrameSettings => {
  const parsed = StoredSchema.safeParse(stored);

  if (!parsed.success) throw unreadable();

  const { album, source, brightness, layout, photoOrder, ...rest } = parsed.data;
  const saved = part(FramePhotoSourceSchema, source);

  const chosen: FramePhotoSource | undefined =
    saved ?? (album ? { kind: 'album', id: album } : undefined);

  const tidy = part(FrameLayoutSchema, layout);

  return {
    ...rest,
    photoOrder: photoOrder ?? 'album',
    brightness: part(FrameBrightnessSchema, brightness) ?? DEFAULTS.brightness,
    ...(chosen ? { source: chosen } : {}),
    layout: tidy ? tidyLayout(tidy) : DEFAULTS.layout,
  };
};

/** Applies an update: what it leaves out keeps its value, `source: null` clears the source. */
export const applyFrameSettings = (
  current: FrameSettings,
  update: FrameSettingsUpdate,
): FrameSettings => {
  const source = update.source === undefined ? current.source : (update.source ?? undefined);

  return {
    photoSeconds: update.photoSeconds ?? current.photoSeconds,
    photoOrder: update.photoOrder ?? current.photoOrder,
    night: update.night ?? current.night,
    brightness: update.brightness ?? current.brightness,
    ...(source ? { source } : {}),
    layout: update.layout ? tidyLayout(update.layout) : current.layout,
  };
};

/** The layout with each of a camera's cards ringing or not; ringing is the default, so unset. */
export const withCameraRing = (
  layout: FrameLayout,
  camera: string,
  ring: boolean,
): FrameLayout => ({
  ...layout,
  tabs: layout.tabs.map((tab) => ({
    ...tab,
    pages: tab.pages.map((page) => ({
      cards: page.cards.map((card) => {
        if (card.kind !== 'camera' || card.entity !== camera) return card;

        const next: FrameCard = { ...card, ring: false };

        if (ring) delete next.ring;

        return next;
      }),
    })),
  })),
});

/**
 * The frame's settings, a small record beside the pairings in the profile's secrets store, like
 * the connectors' own. Listeners hear each saved change so open frames update at once.
 */
export const createFrameSettings = (row: SecretRow) => {
  let cached: FrameSettings | undefined;
  const key = `frame-settings:${crypto.randomUUID()}`;
  const listeners = new Set<() => void>();

  const read = async (): Promise<FrameSettings> => {
    if (cached) return cached;

    const stored = await row.read();

    cached = stored === undefined ? DEFAULTS : parseStored(stored);

    return cached;
  };

  // Each change in turn, from the settings as the last one left them.
  const change = (update: (current: FrameSettings) => FrameSettingsUpdate) =>
    serialize(key, async () => {
      const current = await read();
      const next = applyFrameSettings(current, update(current));

      await row.write(next);
      cached = next;

      for (const listener of listeners) listener();

      return next;
    });

  return {
    read,
    save: (update: FrameSettingsUpdate) => change(() => update),
    /** Whether a camera's doorbell fills the frame when it rings, on each of its cards. */
    cameraRing: (camera: string, ring: boolean) =>
      change(({ layout }) => ({ layout: withCameraRing(layout, camera, ring) })),
    /** The entity cards' entities as last read, for Home Assistant's frame snapshot to read synchronously. */
    pinned: () => (cached ? pinnedEntities(cached.layout) : []),
    /** The owner's icons for area chips, by area id. */
    areaIcons: (): Readonly<Record<string, FrameIconName>> => cached?.layout.areaIcons ?? {},
    /** The cameras the layout's camera cards name, the only ones a frame may watch. */
    cameras: () =>
      (cached?.layout.tabs ?? []).flatMap((tab) =>
        tabCards(tab).flatMap((card) =>
          card.kind === 'camera' && card.entity ? [card.entity] : [],
        ),
      ),
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
  };
};

export type FrameSettingsStore = ReturnType<typeof createFrameSettings>;
