import type { FrameHomeCall } from '@visor/shared/frame';
import type { FrameMediaQueue } from '@visor/shared/frame-devices';
import { record } from '@visor/shared/json-shape';
import { RequestError } from '@visor/shared/responses';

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
  if (!members?.every((member) => member.startsWith('media_player.') && member !== entity))
    throw invalid('Choose other speakers to play with it.');

  return { group_members: members };
};

/**
 * The data a speaker's view sends with each service beyond play, pause and skip, once `checkCall`
 * has found the speaker says it can. That `join`'s speakers are pinned is the caller's to check.
 */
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

const queueItem = (value: unknown): FrameMediaQueue['items'] => {
  const item = record(value);
  const media = record(item.media_item);
  const title = text(media.name) ?? text(item.name);

  if (!title) return [];

  const artists = Array.isArray(media.artists) ? media.artists : [];
  const artist = text(record(artists[0]).name);

  const duration =
    typeof item.duration === 'number' && item.duration > 0 ? item.duration : undefined;

  return [{ title, ...(artist ? { artist } : {}), ...(duration ? { duration } : {}) }];
};

/**
 * What Music Assistant's `get_queue` answers for a speaker, as the frame's queue: the item after
 * the one playing. Other speakers' queues Home Assistant doesn't share, so they answer none.
 */
export const mediaQueue = (entity: string, response: unknown): FrameMediaQueue => {
  const queue = record(record(record(response).response)[entity]);

  return { items: queueItem(queue.next_item) };
};

/** Whether Music Assistant plays through this speaker, which is the one that shares its queue. */
export const sharesQueue = (entity: string, registry: Registry) =>
  registry.entities.get(entity)?.platform === 'music_assistant';
