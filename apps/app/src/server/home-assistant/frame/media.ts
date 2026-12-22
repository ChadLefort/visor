import type { FrameMediaQueue } from '@visor/frame-shared/wire/devices';
import type { FrameHomeCall } from '@visor/frame-shared/wire/frame';
import { RequestError } from '@visor/shared/responses';
import * as z from 'zod/mini';

import type { Registry } from '../registry';

const invalid = (message: string) => new RequestError('invalid-request', message);

const REPEATS = new Set(['off', 'all', 'one']);

const seekTo = (position: number | undefined, attributes: Record<string, unknown>) => {
  if (position === undefined) throw invalid('Send where to seek to.');

  const duration = attributes.media_duration;

  if (typeof duration === 'number' && position > duration) throw invalid('Seek within the track.');

  return { seek_position: position };
};

const joining = (entity: string, members: string[] | undefined) => {
  if (!members?.every((member) => member.startsWith('media_player.') && member !== entity)) {
    throw invalid('Choose other speakers to play with it.');
  }

  return { group_members: members };
};

export const mediaData = (
  { entity, service, data = {} }: FrameHomeCall,
  attributes: Record<string, unknown>,
): Record<string, unknown> => {
  switch (service) {
    case 'volume_set':
      if (data.volume === undefined) throw invalid('Send the volume to set.');

      return { volume_level: Math.round(data.volume) / 100 };
    case 'media_seek':
      return seekTo(data.position, attributes);
    case 'shuffle_set':
      if (data.shuffle === undefined) throw invalid('Say whether to shuffle.');

      return { shuffle: data.shuffle };
    case 'repeat_set':
      if (!data.mode || !REPEATS.has(data.mode)) throw invalid('Repeat is off, all or one.');

      return { repeat: data.mode };
    case 'join':
      return joining(entity, data.members);
    default:
      return {};
  }
};

const text = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, 200) : undefined;

const OptionalSchema = z.optional(z.unknown());

const NamedSchema = z.catch(z.object({ name: OptionalSchema }), {});

const QueueItemSchema = z.catch(
  z.object({
    name: OptionalSchema,
    duration: OptionalSchema,
    media_item: z.catch(
      z.object({ name: OptionalSchema, artists: z.catch(z.array(NamedSchema), []) }),
      { artists: [] },
    ),
  }),
  { media_item: { artists: [] } },
);

const QueueResponseSchema = z.catch(
  z.object({
    response: z.catch(
      z.record(z.string(), z.catch(z.object({ next_item: OptionalSchema }), {})),
      {},
    ),
  }),
  { response: {} },
);

const queueItem = (value: unknown): FrameMediaQueue['items'] => {
  const item = z.parse(QueueItemSchema, value);
  const media = item.media_item;
  const title = text(media.name) ?? text(item.name);

  if (!title) return [];

  const artist = text(media.artists[0]?.name);

  const duration =
    typeof item.duration === 'number' && item.duration > 0 ? item.duration : undefined;

  return [{ title, ...(artist ? { artist } : {}), ...(duration ? { duration } : {}) }];
};

export const mediaQueue = (entity: string, response: unknown): FrameMediaQueue => {
  const queue = z.parse(QueueResponseSchema, response).response[entity];

  return { items: queueItem(queue?.next_item) };
};

// oxlint-disable-next-line visor/comments
// Home Assistant doesn't share other speakers' queues, only Music Assistant's.
export const sharesQueue = (entity: string, registry: Registry) =>
  registry.entities.get(entity)?.platform === 'music_assistant';
