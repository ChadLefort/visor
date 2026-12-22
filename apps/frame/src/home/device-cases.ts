import type { FrameEntity } from '@visor/frame-shared/wire/frame';

export type DeviceCase = Pick<
  FrameEntity,
  'speeds' | 'percentage' | 'oscillating' | 'position' | 'tilt' | 'deviceClass'
> & { kind: 'fan' | 'cover' };

const FOUR_SPEEDS: DeviceCase = { kind: 'fan', speeds: 4, percentage: 50 };

export const FAN_STATUS_CASES: readonly {
  name: string;
  device: DeviceCase;
  on: boolean;
  shows: string;
}[] = [
  { name: 'a fan at one of its speeds', device: FOUR_SPEEDS, on: true, shows: 'Speed 2 of 4' },
  {
    name: 'a fan between speeds, at the nearest',
    device: { ...FOUR_SPEEDS, percentage: 70 },
    on: true,
    shows: 'Speed 3 of 4',
  },
  {
    name: 'a fan on at no speed',
    device: { ...FOUR_SPEEDS, percentage: 0 },
    on: true,
    shows: 'On',
  },
  {
    name: 'a fan with too many speeds to count',
    device: { kind: 'fan', speeds: 100, percentage: 40 },
    on: true,
    shows: 'On, 40%',
  },
  { name: 'a fan that is off', device: FOUR_SPEEDS, on: false, shows: 'Off' },
  { name: 'a fan without speeds', device: { kind: 'fan' }, on: true, shows: 'On' },
];

export const DEVICE_VIEW_CASES: readonly { name: string; device: DeviceCase; opens: boolean }[] = [
  { name: 'a fan with speeds', device: FOUR_SPEEDS, opens: true },
  { name: 'a fan that only switches', device: { kind: 'fan' }, opens: false },
  {
    name: 'a fan with an oscillation switch',
    device: { kind: 'fan', oscillating: false },
    opens: true,
  },
  { name: 'a cover with a position', device: { kind: 'cover', position: 50 }, opens: true },
  { name: 'a cover with a tilt', device: { kind: 'cover', tilt: 50 }, opens: true },
  { name: 'a cover that only moves up and down', device: { kind: 'cover' }, opens: false },
];

export const SPEEDS_FIT_CASES: readonly { device: DeviceCase; width: number; fits: boolean }[] = [
  { device: FOUR_SPEEDS, width: 188, fits: false },
  { device: FOUR_SPEEDS, width: 348, fits: true },
  { device: { kind: 'fan' }, width: 1000, fits: false },
];

export const COVER_WORDS_CASES: readonly {
  device: DeviceCase;
  shows: { up: string; down: string };
}[] = [
  { device: { kind: 'cover' }, shows: { up: 'Up', down: 'Down' } },
  { device: { kind: 'cover', deviceClass: 'blind' }, shows: { up: 'Open', down: 'Close' } },
];

export const POSITION_TEXT_CASES: readonly { position: number; shows: string }[] = [
  { position: 0, shows: 'Closed' },
  { position: 40, shows: '40% open' },
  { position: 100, shows: 'Open' },
];
