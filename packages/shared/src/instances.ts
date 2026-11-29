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

/** Another Visor instance to switch to, like an always-on one on a home server. */
export const InstanceSchema = z.strictObject({
  name: InstanceNameSchema,
  url: z.string().check(z.refine((url) => instanceOrigin(url) !== undefined)),
  color: z.optional(InstanceColorSchema),
  icon: z.optional(InstanceIconSchema),
});

export type Instance = z.infer<typeof InstanceSchema>;

/** What a switcher lists: this instance's name and badge as Settings gives them, and the others. */
export const InstanceListSchema = z.object({
  name: z.optional(InstanceNameSchema),
  color: z.optional(InstanceColorSchema),
  icon: z.optional(InstanceIconSchema),
  instances: z.array(InstanceSchema).check(z.maxLength(MAX_INSTANCES)),
});

export type InstanceList = z.infer<typeof InstanceListSchema>;

/** Sent on the dashboard's stream when the instance list changes, as one joins or leaves the group. */
export const INSTANCES_EVENT = 'instances';

export const InstanceStatusSchema = z.record(z.string(), z.boolean());

export const InstanceOnlineSchema = z.object({ online: z.boolean() });

export const instanceColor = ({ name, color }: { name: string; color?: InstanceColor }) =>
  color ??
  INSTANCE_COLORS[
    [...name.toLowerCase()].reduce((sum, character) => sum + (character.codePointAt(0) ?? 0), 0) %
      (INSTANCE_COLORS.length - 1)
  ] ??
  INSTANCE_COLORS[0];

export const withInstanceColor = <T extends { name: string; color?: InstanceColor }>(
  instance: T,
) => ({ ...instance, color: instanceColor(instance) });
