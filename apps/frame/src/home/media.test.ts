import { expect, test } from 'bun:test';

import type { FrameEntity } from '@visor/shared/frame/frame';

import { groupCall, mediaLine, mediaPosition, nextRepeat, playOn, trackTime } from './media';

const speaker = (fields: Partial<FrameEntity> = {}): FrameEntity => ({
  id: 'media_player.living',
  kind: 'media',
  name: 'Living Room',
  state: 'playing',
  sensitive: false,
  mediaControls: ['seek', 'volume', 'group'],
  ...fields,
});

const AT = Date.parse('2026-11-12T19:40:00Z');

test('the track moves on from where Home Assistant said while it plays, never past its end', () => {
  const entity = speaker({
    mediaPosition: 134,
    mediaPositionAt: '2026-11-12T19:40:00.000Z',
    mediaDuration: 336,
  });

  expect(mediaPosition(entity, 'playing', AT + 10_000)).toBe(144);
  expect(mediaPosition(entity, 'paused', AT + 10_000)).toBe(134);
  expect(mediaPosition(entity, 'playing', AT + 3_600_000)).toBe(336);
  expect(mediaPosition(speaker(), 'playing', AT)).toBeUndefined();
});

test('times read as minutes and seconds, with hours past an hour', () => {
  expect(trackTime(134.6)).toBe('2:14');
  expect(trackTime(5)).toBe('0:05');
  expect(trackTime(3729)).toBe('1:02:09');
});

test('repeat goes off, all, one and round again', () => {
  expect(nextRepeat(undefined)).toBe('all');
  expect(nextRepeat('all')).toBe('one');
  expect(nextRepeat('one')).toBe('off');
});

test("the header says the room and what it's playing from", () => {
  expect(mediaLine('Living room', speaker({ mediaSource: 'Spotify' }), 'playing')).toBe(
    'Living room, playing from Spotify',
  );
  expect(mediaLine(undefined, speaker({ mediaSource: 'Spotify' }), 'paused')).toBe(
    'Paused from Spotify',
  );
  expect(mediaLine('Kitchen', speaker(), 'idle')).toBe('Kitchen');
});

test('play on lists itself, then pinned speakers that group, and a tap joins or leaves', () => {
  const kitchen = speaker({ id: 'media_player.kitchen', name: 'Kitchen' });
  const office = speaker({ id: 'media_player.office', name: 'Office' });
  const plain = speaker({ id: 'media_player.tv', mediaControls: [] });
  const living = speaker({ groupMembers: ['media_player.living', 'media_player.kitchen'] });

  expect(
    playOn(living, [living, kitchen, office, plain]).map(({ entity, on }) => [entity.id, on]),
  ).toEqual([
    ['media_player.living', true],
    ['media_player.kitchen', true],
    ['media_player.office', false],
  ]);
  expect(playOn(plain, [living])).toEqual([]);
  expect(groupCall(living, kitchen, true)).toEqual({
    entity: 'media_player.kitchen',
    service: 'unjoin',
  });
  expect(groupCall(living, office, false)).toEqual({
    entity: 'media_player.living',
    service: 'join',
    data: { members: ['media_player.office'] },
  });
});
