import type { FrameEntity, FrameHomeCall } from '@visor/shared/frame';
import { readingText } from '@visor/shared/frame-format';

import { lastedText, sinceText } from '../time/format';
import type { IconName } from '../ui/Icon';
import { climateStatus, humanize } from './climate';
import { fanStatus } from './devices';
import { vacuumStatus } from './vacuum';

/** Entities a tap turns on and off. */
export const TOGGLES = new Set<FrameEntity['kind']>(['light', 'switch', 'fan']);

export const isOn = (entity: FrameEntity) => entity.state === 'on';

export const unavailable = (entity: FrameEntity) =>
  entity.state === 'unavailable' || entity.state === 'unknown';

const hex = (value: number) =>
  Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, '0');

/** `#rrggbb` at `alpha`, as rgba(), which the frame's WebView draws where it won't 8-digit hex. */
export const tint = (color: string, alpha: number) => {
  const channels = [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16));

  return `rgba(${channels.join(', ')}, ${alpha})`;
};

/** `#rrggbb` taken toward black, for text that reads on a light's own color. */
export const shade = (color: string, share: number) =>
  `#${[1, 3, 5].map((start) => hex(Number.parseInt(color.slice(start, start + 2), 16) * share)).join('')}`;

/** A tile's second line: "On, 80%", "Locked", "Heating to 70°, 68° now". */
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

/** Where a person is: Home, Away, or the zone Home Assistant names. */
const personText = (state: string) =>
  state === 'home' ? 'Home' : state === 'not_home' ? 'Away' : state;

// Under an hour it says how long; after, since when.
const HOUR_MS = 3_600_000;

/**
 * How long an entity has been as it is, after its state's word: "On for 12 m", "Home since
 * 5:12 PM". None when Visor didn't say when it changed.
 */
export const lastedSince = (entity: FrameEntity, state: string, now: number) => {
  if (!entity.since || unavailable({ ...entity, state })) return undefined;

  const at = Date.parse(entity.since);
  const word = stateText({ ...entity, state });

  return now - at < HOUR_MS
    ? `${word} for ${lastedText(now - at)}`
    : `${word} since ${sinceText(new Date(at), new Date(now))}`;
};

/** Whether an alarm is armed or on its way to it, when Disarm is what it offers. */
export const isArmed = (entity: FrameEntity) =>
  entity.state.startsWith('armed_') || ['arming', 'pending', 'triggered'].includes(entity.state);

/** The code an alarm wants with this call, to disarm or to arm when it asks for that too, if any. */
export const codeFor = (entity: FrameEntity, arming: boolean) =>
  !arming || entity.codeToArm === true ? entity.code : undefined;

const SHEETS = new Set<FrameEntity['kind']>([
  'switch',
  'binary_sensor',
  'scene',
  'alarm',
  'person',
]);

/**
 * Whether an entity's card opens a sheet over the tab: the smaller kinds, and the covers that ask
 * first, like a garage door.
 */
export const hasSheet = (entity: FrameEntity) =>
  entity.kind === 'cover' ? entity.sensitive : SHEETS.has(entity.kind);

/** Whether a lock, cover or alarm reads as open, which the frame marks in the warning color. */
export const isOpen = (entity: FrameEntity) =>
  entity.state === 'unlocked' || entity.state === 'open' || entity.state === 'opening';

/**
 * What a lock's button does: unlock it when locked, else lock it, which Visor answers with a
 * question first. A cover never goes by its state, which a template cover only guesses.
 */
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

/** A cover's icon by its device class: a garage door, a gate, blinds; else arrows up and down. */
export const coverIcon = (entity: FrameEntity): IconName =>
  (entity.deviceClass && COVER_ICONS[entity.deviceClass]) || 'arrowUpDown';
