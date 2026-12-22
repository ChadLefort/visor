import { FRAME_MEDIA_REPEATS } from '@visor/frame-shared/wire/frame';
import type { FrameEntity, FrameHomeCall, FrameMediaControl } from '@visor/frame-shared/wire/frame';

export const canDo = (entity: FrameEntity, control: FrameMediaControl) =>
  entity.mediaControls?.includes(control) ?? false;

export const mediaPosition = (entity: FrameEntity, state: string | undefined, now: number) => {
  if (entity.mediaPosition === undefined) return undefined;

  const since =
    state === 'playing' && entity.mediaPositionAt
      ? Math.max(0, (now - Date.parse(entity.mediaPositionAt)) / 1000)
      : 0;

  const at = entity.mediaPosition + (Number.isNaN(since) ? 0 : since);

  return entity.mediaDuration === undefined ? at : Math.min(at, entity.mediaDuration);
};

export const trackTime = (seconds: number) => {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, '0');

  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`;
};

export const nextRepeat = (repeat: FrameEntity['repeat']) =>
  FRAME_MEDIA_REPEATS[
    (FRAME_MEDIA_REPEATS.indexOf(repeat ?? 'off') + 1) % FRAME_MEDIA_REPEATS.length
  ] ?? 'off';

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

export const groupCall = (entity: FrameEntity, other: FrameEntity, on: boolean): FrameHomeCall =>
  on
    ? { entity: other.id, service: 'unjoin' }
    : { entity: entity.id, service: 'join', data: { members: [other.id] } };
