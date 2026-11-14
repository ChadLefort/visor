import type { FrameEntity } from '@visor/shared/frame';

import type { IconName } from '../ui/Icon';

// Home Assistant's names that read better said another way.
const NAMES: Record<string, string> = { heat_cool: 'Heat and cool' };

/**
 * One of Home Assistant's names as words in sentence case: `fan_only` is "Fan only", `NoHold`
 * "No hold", `PermanentHold` "Permanent hold", `heat_cool` "Heat and cool".
 */
export const humanize = (name: string) => {
  const known = NAMES[name];

  if (known) return known;

  const words = name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();

  return words.charAt(0).toUpperCase() + words.slice(1);
};

const MODE_ICONS: Record<string, IconName> = {
  cool: 'snowflake',
  heat: 'flame',
  heat_cool: 'thermometer',
  auto: 'thermometer',
  fan_only: 'fan',
  dry: 'droplet',
};

const degrees = (value: number | undefined) =>
  value === undefined ? undefined : `${Math.round(value * 2) / 2}°`;

export type ClimateStatus = { icon: IconName; tone: 'heat' | 'cool' | 'quiet'; text: string };

/**
 * What a thermostat is doing, from Home Assistant's action first and then its mode: heating or
 * cooling in their colors, idle in the mode's icon ("Idle, cool at 71°"), or off.
 */
export const climateStatus = (entity: FrameEntity): ClimateStatus => {
  const target = degrees(entity.target);
  const to = target ? ` to ${target}` : '';

  if (entity.state === 'off' || entity.hvacAction === 'off')
    return { icon: 'power', tone: 'quiet', text: 'Off' };

  if (entity.hvacAction === 'heating') return { icon: 'flame', tone: 'heat', text: `Heating${to}` };

  if (entity.hvacAction === 'cooling')
    return { icon: 'snowflake', tone: 'cool', text: `Cooling${to}` };

  const mode = humanize(entity.state).toLowerCase();

  return {
    icon: MODE_ICONS[entity.state] ?? 'thermometer',
    tone: 'quiet',
    text: target ? `Idle, ${mode} at ${target}` : `Idle, ${mode}`,
  };
};

/** The room's reading: "68° now, 41% humidity", what Home Assistant gives of it. */
export const climateReading = (entity: FrameEntity) =>
  [
    entity.current === undefined ? undefined : `${degrees(entity.current)} now`,
    entity.humidity === undefined ? undefined : `${Math.round(entity.humidity)}% humidity`,
  ]
    .filter(Boolean)
    .join(', ');

// A segment's label at 17 px is about this wide a letter, with this much padding beside it.
const LETTER_PX = 9;
const SEGMENT_PADDING_PX = 36;

const segmentWidth = (label: string) => label.length * LETTER_PX + SEGMENT_PADDING_PX;

/**
 * How a set of choices lays out in `width`: one segmented row when every label fits whole, else a
 * grid of chips, three to a row when the labels are short and two when they're not. No label is
 * ever cut short or wrapped: a segmented row shares its width evenly, and while one word widens
 * its segment, a label of several words wraps once it's wider than its share.
 */
export const choiceLayout = (labels: readonly string[], width: number) => {
  const needed = labels.reduce((sum, label) => sum + segmentWidth(label), 0);
  const share = width / labels.length;

  if (
    needed <= width &&
    labels.every((label) => !label.includes(' ') || segmentWidth(label) <= share)
  )
    return { kind: 'segments' as const };

  return { kind: 'chips' as const, columns: labels.every((label) => label.length <= 10) ? 3 : 2 };
};
