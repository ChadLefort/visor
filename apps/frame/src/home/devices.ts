import type { FrameEntity } from '@visor/shared/frame/frame';

const MOST_SPEEDS = 6;

const QUARTERS = [25, 50, 75, 100];

export const fanSpeeds = (entity: FrameEntity) => {
  const count = entity.speeds;

  if (count === undefined || count < 2) return [];

  if (count > MOST_SPEEDS) return QUARTERS.map((percent) => ({ percent, label: `${percent}%` }));

  return Array.from({ length: count }, (_, index) => ({
    percent: Math.round(((index + 1) * 100) / count),
    label: String(index + 1),
  }));
};

export const fanSpeedAt = (entity: FrameEntity, percent: number | undefined) => {
  const speeds = fanSpeeds(entity);

  if (!speeds.length || !percent) return undefined;

  return speeds.reduce(
    (best, speed, index) =>
      Math.abs(speed.percent - percent) < Math.abs((speeds[best]?.percent ?? 0) - percent)
        ? index
        : best,
    0,
  );
};

export const fanStatus = (entity: FrameEntity, on: boolean, percent = entity.percentage) => {
  if (!on) return 'Off';

  const at = fanSpeedAt(entity, percent);

  if (at === undefined) return 'On';

  return (entity.speeds ?? 0) > MOST_SPEEDS
    ? `On, ${Math.round(percent ?? 0)}%`
    : `Speed ${at + 1} of ${entity.speeds}`;
};

export const fanHasView = (entity: FrameEntity) =>
  fanSpeeds(entity).length > 0 ||
  entity.oscillating !== undefined ||
  entity.direction !== undefined ||
  (entity.presets?.length ?? 0) > 1;

export const coverHasView = (entity: FrameEntity) =>
  entity.position !== undefined || entity.tilt !== undefined;

export const coverWords = (entity: FrameEntity) =>
  entity.deviceClass ? { up: 'Open', down: 'Close' } : { up: 'Up', down: 'Down' };

export const POSITION_STEPS = [0, 25, 50, 75, 100] as const;

export const TILTS = [
  { position: 0, label: 'Closed' },
  { position: 50, label: 'Half' },
  { position: 100, label: 'Open' },
] as const;

export const tiltAt = (tilt: number) =>
  TILTS.reduce((best, each) =>
    Math.abs(each.position - tilt) < Math.abs(best.position - tilt) ? each : best,
  ).position;

export const positionText = (position: number) =>
  position <= 0 ? 'Closed' : position >= 100 ? 'Open' : `${Math.round(position)}% open`;

const SPEED_MIN = 48;
const SWITCH_ROOM = 72;

export const speedsFit = (entity: FrameEntity, width: number) => {
  const count = fanSpeeds(entity).length;

  return count > 0 && width - SWITCH_ROOM >= count * SPEED_MIN + (count - 1) * 2;
};
