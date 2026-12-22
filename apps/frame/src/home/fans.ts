import type { FrameEntity } from '@visor/frame-shared/wire/frame';

export const FRAME_FAN_MOST_SPEEDS = 6;

const QUARTERS = [25, 50, 75, 100];

export const fanSpeeds = ({ speeds }: Pick<FrameEntity, 'speeds'>) => {
  if (speeds === undefined || speeds < 2) return [];

  if (speeds > FRAME_FAN_MOST_SPEEDS) {
    return QUARTERS.map((percent) => ({ percent, label: `${percent}%` }));
  }

  return Array.from({ length: speeds }, (_, index) => ({
    percent: Math.round(((index + 1) * 100) / speeds),
    label: String(index + 1),
  }));
};

// oxlint-disable-next-line visor/comments -- the Android generator emits these as JVM tests
/** The Android frame's `Devices.fanSpeeds` tests are generated from these too. */
export const FRAME_FAN_SPEED_CASES: readonly {
  name: string;
  speeds?: number;
  shows: readonly { percent: number; label: string }[];
}[] = [
  { name: 'a fan that reports no speeds', shows: [] },
  { name: 'a fan with one speed', speeds: 1, shows: [] },
  {
    name: 'a fan with two speeds',
    speeds: 2,
    shows: [
      { percent: 50, label: '1' },
      { percent: 100, label: '2' },
    ],
  },
  {
    name: 'a fan with three speeds',
    speeds: 3,
    shows: [
      { percent: 33, label: '1' },
      { percent: 67, label: '2' },
      { percent: 100, label: '3' },
    ],
  },
  {
    name: 'a fan with four speeds',
    speeds: 4,
    shows: [
      { percent: 25, label: '1' },
      { percent: 50, label: '2' },
      { percent: 75, label: '3' },
      { percent: 100, label: '4' },
    ],
  },
  {
    name: 'a fan with six speeds',
    speeds: 6,
    shows: [
      { percent: 17, label: '1' },
      { percent: 33, label: '2' },
      { percent: 50, label: '3' },
      { percent: 67, label: '4' },
      { percent: 83, label: '5' },
      { percent: 100, label: '6' },
    ],
  },
  {
    name: 'a fan with seven speeds, in quarters',
    speeds: 7,
    shows: [
      { percent: 25, label: '25%' },
      { percent: 50, label: '50%' },
      { percent: 75, label: '75%' },
      { percent: 100, label: '100%' },
    ],
  },
  {
    name: 'a fan with a hundred speeds, in quarters',
    speeds: 100,
    shows: [
      { percent: 25, label: '25%' },
      { percent: 50, label: '50%' },
      { percent: 75, label: '75%' },
      { percent: 100, label: '100%' },
    ],
  },
];
