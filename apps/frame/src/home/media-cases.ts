import type { FrameHomeCall } from '@visor/frame-shared/wire/frame';

export const MEDIA_POSITION_CASES: readonly {
  name: string;
  state: string;
  position?: number;
  duration?: number;
  sinceMs: number;
  shows?: number;
}[] = [
  {
    name: 'moves on while it plays',
    state: 'playing',
    position: 134,
    duration: 336,
    sinceMs: 10_000,
    shows: 144,
  },
  {
    name: 'stays put while paused',
    state: 'paused',
    position: 134,
    duration: 336,
    sinceMs: 10_000,
    shows: 134,
  },
  {
    name: 'never passes the end',
    state: 'playing',
    position: 134,
    duration: 336,
    sinceMs: 3_600_000,
    shows: 336,
  },
  { name: 'has none without a position', state: 'playing', sinceMs: 0 },
];

export const TRACK_TIME_CASES: readonly { seconds: number; shows: string }[] = [
  { seconds: 134.6, shows: '2:14' },
  { seconds: 5, shows: '0:05' },
  { seconds: 3729, shows: '1:02:09' },
];

export const MEDIA_LINE_CASES: readonly {
  room?: string;
  source?: string;
  state: string;
  shows: string;
}[] = [
  {
    room: 'Living room',
    source: 'Spotify',
    state: 'playing',
    shows: 'Living room, playing from Spotify',
  },
  { source: 'Spotify', state: 'paused', shows: 'Paused from Spotify' },
  { room: 'Kitchen', state: 'idle', shows: 'Kitchen' },
];

const PINNED_SPEAKERS = [
  {
    id: 'media_player.living',
    groups: true,
    members: ['media_player.living', 'media_player.kitchen'],
  },
  { id: 'media_player.kitchen', groups: true, members: [] },
  { id: 'media_player.office', groups: true, members: [] },
  { id: 'media_player.tv', groups: false, members: [] },
];

export const PLAY_ON_CASES: readonly {
  name: string;
  speaker: string;
  speakers: readonly { id: string; groups: boolean; members: readonly string[] }[];
  shows: readonly [id: string, on: boolean][];
}[] = [
  {
    name: 'lists itself, then the pinned speakers that group, on when joined',
    speaker: 'media_player.living',
    speakers: PINNED_SPEAKERS,
    shows: [
      ['media_player.living', true],
      ['media_player.kitchen', true],
      ['media_player.office', false],
    ],
  },
  {
    name: "lists nothing for a speaker that can't group",
    speaker: 'media_player.tv',
    speakers: PINNED_SPEAKERS,
    shows: [],
  },
];

export const GROUP_CALL_CASES: readonly {
  speaker: string;
  other: string;
  on: boolean;
  shows: FrameHomeCall;
}[] = [
  {
    speaker: 'media_player.living',
    other: 'media_player.kitchen',
    on: true,
    shows: { entity: 'media_player.kitchen', service: 'unjoin' },
  },
  {
    speaker: 'media_player.living',
    other: 'media_player.office',
    on: false,
    shows: {
      entity: 'media_player.living',
      service: 'join',
      data: { members: ['media_player.office'] },
    },
  },
];
