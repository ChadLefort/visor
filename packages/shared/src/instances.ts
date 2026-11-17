import * as z from 'zod/mini';

import { isWebOrigin } from './wire';

/** The theme's colors, offered first in the picker; any hex color works. */
export const INSTANCE_COLORS = [
  '#4ec9b0',
  '#569cd6',
  '#c586c0',
  '#ce9178',
  '#dcdcaa',
  '#ff8e87',
] as const;

export const InstanceColorSchema = z.string().check(z.regex(/^#[\da-f]{6}$/i));

export type InstanceColor = z.infer<typeof InstanceColorSchema>;

/** What a badge can show instead of the name's first letter: the machine or its system. */
export const INSTANCE_ICONS = [
  'laptop',
  'desktop',
  'server',
  'home',
  'cloud',
  'apple',
  'ubuntu',
  'debian',
  'fedora',
  'arch',
  'nixos',
  'linux',
  'raspberry-pi',
] as const;

export const InstanceIconSchema = z.enum(INSTANCE_ICONS);

export type InstanceIcon = z.infer<typeof InstanceIconSchema>;

export const MAX_INSTANCES = 20;

/** Where the app keeps what it needs offline; the offline page reads it too, without the app. */
export const RECOVERY_KEY = 'visor:instances:recovery';

const NAME = /^[^\p{Cc}]{1,40}$/u;

/** The URL as a bare HTTP(S) origin without credentials, or undefined. */
export const instanceOrigin = (url: string) => (isWebOrigin(url) ? url : undefined);

export const InstanceNameSchema = z.string().check(
  z.regex(NAME),
  z.refine((value) => value.trim() === value),
);

export const MAX_SHORT_NAME = 5;

/** What tight rows show beside the badge, like M3: letters, digits and a few plain symbols. */
export const InstanceShortNameSchema = z.string().check(z.regex(/^[\p{L}\p{N}.+#&_-]{1,5}$/u));

/** Another Visor instance to switch to, like an always-on one on a home server. */
export const InstanceSchema = z.strictObject({
  name: InstanceNameSchema,
  url: z.string().check(z.refine((url) => instanceOrigin(url) !== undefined)),
  color: z.optional(InstanceColorSchema),
  icon: z.optional(InstanceIconSchema),
  shortName: z.optional(InstanceShortNameSchema),
});

export type Instance = z.infer<typeof InstanceSchema>;

export const InstanceStatusSchema = z.record(z.string(), z.boolean());

export const InstanceOnlineSchema = z.object({ online: z.boolean() });

export const instanceColor = ({ name, color }: { name: string; color?: InstanceColor }) =>
  color ??
  INSTANCE_COLORS[
    [...name.toLowerCase()].reduce((sum, character) => sum + (character.codePointAt(0) ?? 0), 0) %
      (INSTANCE_COLORS.length - 1)
  ] ??
  INSTANCE_COLORS[0];

/**
 * The short name the owner set, else one from the name: its last word when that's short enough,
 * like M3 from Mac M3, else the name's first letters without its spaces.
 */
export const instanceShortName = ({ name, shortName }: { name: string; shortName?: string }) => {
  if (shortName) return shortName;

  const last = name.trim().split(/\s+/).at(-1) ?? '';

  if ([...last].length <= MAX_SHORT_NAME) return last;

  return [...name.replaceAll(/\s/g, '')].slice(0, MAX_SHORT_NAME).join('');
};
