import type { FrameEntity, FrameHomeCall } from '@visor/shared/frame/frame';
import { readingText } from '@visor/shared/frame/frame-format';

import { lastedText, sinceText } from '../time/format';
import type { IconName } from '../ui/Icon';
import { climateStatus, humanize } from './climate';
import { fanStatus } from './devices';
import { vacuumStatus } from './vacuum';

export const TOGGLES = new Set<FrameEntity['kind']>(['light', 'switch', 'fan']);

const isOn = (entity: FrameEntity) => entity.state === 'on';

export const unavailable = (entity: FrameEntity) =>
  entity.state === 'unavailable' || entity.state === 'unknown';

/** `#rrggbb` at `alpha`, as rgba(), which the frame's WebView draws where it won't 8-digit hex. */
export const tint = (color: string, alpha: number) => {
  const channels = [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16));

  return `rgba(${channels.join(', ')}, ${alpha})`;
};

export const stateText = (entity: FrameEntity) => {
  if (unavailable(entity)) return 'Unavailable';

  switch (entity.kind) {
    case 'light':
      return isOn(entity)
        ? entity.brightness === undefined
          ? 'On'
          : `On, ${Math.round(entity.brightness)}%`
        : 'Off';
    case 'switch':
      return isOn(entity) ? 'On' : 'Off';
    case 'fan':
      return fanStatus(entity, isOn(entity));
    case 'lock':
      return humanize(entity.state);
    case 'cover':
      return humanize(entity.state);
    case 'binary_sensor':
      return isOn(entity) ? 'Open' : 'Closed';
    case 'media':
      return [humanize(entity.state), entity.mediaTitle].filter(Boolean).join(', ');
    case 'climate':
      return climateStatus(entity).text;
    case 'vacuum':
      return vacuumStatus(entity);
    case 'person':
      return personText(entity.state);
    default:
      return entity.unit ? readingText(entity.state, entity.unit) : humanize(entity.state);
  }
};

const personText = (state: string) =>
  state === 'home' ? 'Home' : state === 'not_home' ? 'Away' : state;

const HOUR_MS = 3_600_000;

export const lastedSince = (entity: FrameEntity, state: string, now: number) => {
  if (!entity.since || unavailable({ ...entity, state })) return undefined;

  const at = Date.parse(entity.since);
  const word = stateText({ ...entity, state });

  return now - at < HOUR_MS
    ? `${word} for ${lastedText(now - at)}`
    : `${word} since ${sinceText(new Date(at), new Date(now))}`;
};

export const isArmed = (entity: FrameEntity) =>
  entity.state.startsWith('armed_') || ['arming', 'pending', 'triggered'].includes(entity.state);

export const codeFor = (entity: FrameEntity, arming: boolean) =>
  !arming || entity.codeToArm === true ? entity.code : undefined;

const SHEETS = new Set<FrameEntity['kind']>([
  'switch',
  'binary_sensor',
  'scene',
  'alarm',
  'person',
]);

export const hasSheet = (entity: FrameEntity) =>
  entity.kind === 'cover' ? entity.sensitive : SHEETS.has(entity.kind);

export const isOpen = (entity: FrameEntity) =>
  entity.state === 'unlocked' || entity.state === 'open' || entity.state === 'opening';

export const lockCall = (entity: FrameEntity): FrameHomeCall => ({
  entity: entity.id,
  service: entity.state === 'locked' ? 'unlock' : 'lock',
});

const COVER_ICONS: Record<string, IconName> = {
  garage: 'garage',
  gate: 'fence',
  door: 'door',
  window: 'window',
  blind: 'blinds',
  shade: 'blinds',
  shutter: 'blinds',
  curtain: 'blinds',
  awning: 'blinds',
};

export const coverIcon = (entity: FrameEntity): IconName =>
  (entity.deviceClass && COVER_ICONS[entity.deviceClass]) || 'arrowUpDown';
