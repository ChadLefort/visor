export const FRAME_COVER_POSITIONS = [0, 25, 50, 75, 100] as const;

export const FRAME_COVER_TILTS = [
  { position: 0, label: 'Closed' },
  { position: 50, label: 'Half' },
  { position: 100, label: 'Open' },
] as const;

export const coverTiltAt = (tilt: number) =>
  FRAME_COVER_TILTS.reduce((best, each) =>
    Math.abs(each.position - tilt) < Math.abs(best.position - tilt) ? each : best,
  ).position;

// oxlint-disable-next-line visor/comments -- the Android generator emits these as JVM tests
/** The Android frame's `Devices.tiltAt` tests are generated from these too. */
export const FRAME_TILT_CASES: readonly {
  tilt: number;
  shows: (typeof FRAME_COVER_TILTS)[number]['position'];
}[] = [
  { tilt: 10, shows: 0 },
  { tilt: 40, shows: 50 },
  { tilt: 80, shows: 100 },
];
