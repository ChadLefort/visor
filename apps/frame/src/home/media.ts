import type { FrameEntity, FrameHomeCall, FrameMediaControl } from '@visor/shared/frame';

export const canDo = (entity: FrameEntity, control: FrameMediaControl) =>
  entity.mediaControls?.includes(control) ?? false;

/**
 * Where the track is now, in seconds: where Home Assistant last said it was, moved on by the time
 * since while it plays, never past its end.
 */
export const mediaPosition = (entity: FrameEntity, state: string | undefined, now: number) => {
  if (entity.mediaPosition === undefined) return undefined;

  const since =
    state === 'playing' && entity.mediaPositionAt
      ? Math.max(0, (now - Date.parse(entity.mediaPositionAt)) / 1000)
      : 0;

  const at = entity.mediaPosition + (Number.isNaN(since) ? 0 : since);

  return entity.mediaDuration === undefined ? at : Math.min(at, entity.mediaDuration);
};

/** "2:14", or "1:02:09" past an hour. */
export const trackTime = (seconds: number) => {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, '0');

  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
};

const REPEATS = ['off', 'all', 'one'] as const;

/** What a tap on repeat sets: off, then all, then one, then off again. */
export const nextRepeat = (repeat: FrameEntity['repeat']) =>
  REPEATS[(REPEATS.indexOf(repeat ?? 'off') + 1) % REPEATS.length] ?? 'off';

/** The speaker's room and what it plays from: "Living room, playing from Spotify". */
export const mediaLine = (
  room: string | undefined,
  entity: FrameEntity,
  state: string | undefined,
) => {
  const doing =
    entity.mediaSource && (state === 'playing' || state === 'paused')
      ? `${state === 'playing' ? 'playing' : 'paused'} from ${entity.mediaSource}`
      : undefined;

  if (room && doing) return `${room}, ${doing}`;

  return room ?? (doing && doing.charAt(0).toUpperCase() + doing.slice(1));
};

/**
 * The speakers it can play on: itself first, then the other pinned speakers that group, each with
 * whether it plays with it now.
 */
export const playOn = (entity: FrameEntity, entities: readonly FrameEntity[]) => {
  if (!canDo(entity, 'group')) return [];

  const members = new Set(entity.groupMembers ?? []);

  return [
    { entity, on: true },
    ...entities
      .filter((other) => other.kind === 'media' && other.id !== entity.id && canDo(other, 'group'))
      .map((other) => ({ entity: other, on: members.has(other.id) })),
  ];
};

/** A tap on another speaker under Play on: it leaves the group if it's in it, else joins. */
export const groupCall = (entity: FrameEntity, other: FrameEntity, on: boolean): FrameHomeCall =>
  on
    ? { entity: other.id, service: 'unjoin' }
    : { entity: entity.id, service: 'join', data: { members: [other.id] } };
