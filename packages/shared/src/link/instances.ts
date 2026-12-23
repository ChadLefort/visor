import * as z from 'zod/mini';

import { isWebOrigin } from '../wire';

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

// oxlint-disable-next-line visor/comments -- a `u` pattern counts code points, where `length` counts UTF-16 units
/** Counted in code points, not UTF-16 units. */
export const MAX_INSTANCE_NAME = 40;

const NAME = new RegExp(`^[^\\p{Cc}]{1,${MAX_INSTANCE_NAME}}$`, 'u');

export const instanceOrigin = (url: string) => (isWebOrigin(url) ? url : undefined);

export const InstanceNameSchema = z.string().check(
  z.regex(NAME),
  z.refine((value) => value.trim() === value),
);

export const InstanceSchema = z.strictObject({
  name: InstanceNameSchema,
  url: z.string().check(z.refine((url) => instanceOrigin(url) !== undefined)),
  color: z.optional(InstanceColorSchema),
  icon: z.optional(InstanceIconSchema),
});

export type Instance = z.infer<typeof InstanceSchema>;

export const InstanceListSchema = z.object({
  name: z.optional(InstanceNameSchema),
  color: z.optional(InstanceColorSchema),
  icon: z.optional(InstanceIconSchema),
  instances: z.array(InstanceSchema).check(z.maxLength(MAX_INSTANCES)),
});

export type InstanceList = z.infer<typeof InstanceListSchema>;

export const INSTANCES_EVENT = 'instances';

export const LINKED_NOW_EVENT = 'linked-now';

export const LINK_EVENT = 'link';

export const InstanceStatusSchema = z.record(z.string(), z.boolean());

export const InstanceOnlineSchema = z.object({ online: z.boolean() });

export const instanceColor = ({ name, color }: { name: string; color?: InstanceColor }) =>
  color ??
  INSTANCE_COLORS[
    Array.from(name.toLowerCase()).reduce(
      (sum, character) => sum + (character.codePointAt(0) ?? 0),
      0,
    ) %
      (INSTANCE_COLORS.length - 1)
  ] ??
  INSTANCE_COLORS[0];

export const withInstanceColor = <T extends { name: string; color?: InstanceColor }>(
  instance: T,
) => ({ ...instance, color: instanceColor(instance) });
