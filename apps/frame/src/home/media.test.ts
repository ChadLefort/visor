import { expect, test } from 'bun:test';

import type { FrameEntity } from '@visor/frame-shared/wire/frame';

import { groupCall, mediaLine, mediaPosition, nextRepeat, playOn, trackTime } from './media';
import {
  GROUP_CALL_CASES,
  MEDIA_LINE_CASES,
  MEDIA_POSITION_CASES,
  PLAY_ON_CASES,
  TRACK_TIME_CASES,
} from './media-cases';

const speaker = (fields: Partial<FrameEntity> = {}): FrameEntity => ({
  id: 'media_player.living',
  kind: 'media',
  name: 'Living Room',
  state: 'playing',
  sensitive: false,
  ...fields,
});

const REPORTED = Date.parse('2026-11-12T19:40:00Z');

test('the track moves on from where Home Assistant said while it plays, never past its end', () => {
  for (const { name, state, position, duration, sinceMs, shows } of MEDIA_POSITION_CASES) {
    const entity = speaker({
      mediaPosition: position,
      mediaPositionAt: new Date(REPORTED).toISOString(),
      mediaDuration: duration,
    });

    expect({ name, shows: mediaPosition(entity, state, REPORTED + sinceMs) }).toEqual({
      name,
      shows,
    });
  }
});

test('times read as minutes and seconds, with hours past an hour', () => {
  for (const { seconds, shows } of TRACK_TIME_CASES) expect(trackTime(seconds)).toBe(shows);
});

test('repeat goes off, all, one and round again', () => {
  expect(nextRepeat(undefined)).toBe('all');
  expect(nextRepeat('all')).toBe('one');
  expect(nextRepeat('one')).toBe('off');
});

test("the header says the room and what it's playing from", () => {
  for (const { room, source, state, shows } of MEDIA_LINE_CASES) {
    expect(mediaLine(room, speaker({ mediaSource: source }), state)).toBe(shows);
  }
});

test('play on lists itself, then pinned speakers that group, and a tap joins or leaves', () => {
  for (const { name, speaker: id, speakers, shows } of PLAY_ON_CASES) {
    const pinned = speakers.map(({ id: other, groups, members }) =>
      speaker({ id: other, groupMembers: [...members], mediaControls: groups ? ['group'] : [] }),
    );

    const playing = pinned.find((entity) => entity.id === id) ?? speaker();

    expect({
      name,
      shows: playOn(playing, pinned).map(({ entity, on }): [string, boolean] => [entity.id, on]),
    }).toEqual({ name, shows: [...shows] });
  }

  for (const { speaker: id, other, on, shows } of GROUP_CALL_CASES) {
    expect(groupCall(speaker({ id }), speaker({ id: other }), on)).toEqual(shows);
  }
});
