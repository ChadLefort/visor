import type { FrameEntity } from '@visor/shared/frame';

// More speeds than this show as quarter steps rather than a button each.
const MOST_SPEEDS = 6;

const QUARTERS = [25, 50, 75, 100];

/** A fan's speeds as the percent each sets and its label: 1 to 4, or 25% to 100% for many. */
export const fanSpeeds = (entity: FrameEntity) => {
  const count = entity.speeds;

  if (count === undefined || count < 2) return [];

  if (count > MOST_SPEEDS) return QUARTERS.map((percent) => ({ percent, label: `${percent}%` }));

  return Array.from({ length: count }, (_, index) => ({
    percent: Math.round(((index + 1) * 100) / count),
    label: String(index + 1),
  }));
};

/** The speed a fan at `percent` is nearest, as an index into `fanSpeeds`, or undefined when off. */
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

/** A fan's line under its name: "Speed 2 of 4", "On, 40%", "On" or "Off". */
export const fanStatus = (entity: FrameEntity, on: boolean, percent = entity.percentage) => {
  if (!on) return 'Off';

  const at = fanSpeedAt(entity, percent);

  if (at === undefined) return 'On';

  return (entity.speeds ?? 0) > MOST_SPEEDS
    ? `On, ${Math.round(percent ?? 0)}%`
    : `Speed ${at + 1} of ${entity.speeds}`;
};

/** Whether a fan does more than turn on and off, so its card opens a screen of its own. */
export const fanHasView = (entity: FrameEntity) =>
  fanSpeeds(entity).length > 0 ||
  entity.oscillating !== undefined ||
  entity.direction !== undefined ||
  (entity.presets?.length ?? 0) > 1;

/** Whether a cover reports where it is or its tilt, so its card opens a screen of its own. */
export const coverHasView = (entity: FrameEntity) =>
  entity.position !== undefined || entity.tilt !== undefined;

/**
 * A cover's two directions: a door, a window or blinds open and close; one with no device class,
 * like a desk lift, goes up and down.
 */
export const coverWords = (entity: FrameEntity) =>
  entity.deviceClass ? { up: 'Open', down: 'Close' } : { up: 'Up', down: 'Down' };

/** The cover's position steps, as the card's light steps are. */
export const POSITION_STEPS = [0, 25, 50, 75, 100] as const;

/** The tilts a cover's screen offers. */
export const TILTS = [
  { position: 0, label: 'Closed' },
  { position: 50, label: 'Half' },
  { position: 100, label: 'Open' },
] as const;

/** The tilt choice nearest `tilt`. */
export const tiltAt = (tilt: number) =>
  TILTS.reduce((best, each) =>
    Math.abs(each.position - tilt) < Math.abs(best.position - tilt) ? each : best,
  ).position;

/** A cover's position in words: "Closed", "Open" or "40% open". */
export const positionText = (position: number) =>
  position <= 0 ? 'Closed' : position >= 100 ? 'Open' : `${Math.round(position)}% open`;

// A speed button's least width, and the switch's beside the speeds with its gap.
const SPEED_MIN = 48;
const SWITCH_ROOM = 72;

/** Whether a fan card `width` px wide inside its padding has room for its speeds by the switch. */
export const speedsFit = (entity: FrameEntity, width: number) => {
  const count = fanSpeeds(entity).length;

  return count > 0 && width - SWITCH_ROOM >= count * SPEED_MIN + (count - 1) * 2;
};
