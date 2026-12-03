import type { FrameEntity } from '@visor/shared/frame/frame';

import type { IconName } from '../ui/Icon';

const NAMES: Record<string, string> = { heat_cool: 'Heat and cool' };

export const humanize = (name: string) => {
  const known = NAMES[name];

  if (known) return known;

  const words = name
    .replaceAll(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replaceAll(/[_-]+/g, ' ')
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

export const climateStatus = (entity: FrameEntity): ClimateStatus => {
  const target = degrees(entity.target);
  const to = target ? ` to ${target}` : '';

  if (entity.state === 'off' || entity.hvacAction === 'off') {
    return { icon: 'power', tone: 'quiet', text: 'Off' };
  }

  if (entity.hvacAction === 'heating') return { icon: 'flame', tone: 'heat', text: `Heating${to}` };

  if (entity.hvacAction === 'cooling') {
    return { icon: 'snowflake', tone: 'cool', text: `Cooling${to}` };
  }

  const mode = humanize(entity.state).toLowerCase();

  return {
    icon: MODE_ICONS[entity.state] ?? 'thermometer',
    tone: 'quiet',
    text: target ? `Idle, ${mode} at ${target}` : `Idle, ${mode}`,
  };
};

export const climateReading = (entity: FrameEntity) =>
  [
    entity.current === undefined ? undefined : `${degrees(entity.current)} now`,
    entity.humidity === undefined ? undefined : `${Math.round(entity.humidity)}% humidity`,
  ]
    .filter(Boolean)
    .join(', ');

const LETTER_PX = 9;
const SEGMENT_PADDING_PX = 36;

const segmentWidth = (label: string) => label.length * LETTER_PX + SEGMENT_PADDING_PX;

export const choiceLayout = (labels: readonly string[], width: number) => {
  const needed = labels.reduce((sum, label) => sum + segmentWidth(label), 0);
  const share = width / labels.length;

  if (
    needed <= width &&
    labels.every((label) => !label.includes(' ') || segmentWidth(label) <= share)
  ) {
    return { kind: 'segments' as const };
  }

  return { kind: 'chips' as const, columns: labels.every((label) => label.length <= 10) ? 3 : 2 };
};
