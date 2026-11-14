import * as z from 'zod/mini';

export const DevicePlatformSchema = z.enum(['ios', 'android']);

export type DevicePlatform = z.infer<typeof DevicePlatformSchema>;

/**
 * A simulator's UDID, a running emulator's adb serial, or `avd:<name>` for an Android virtual
 * device that isn't running yet. Never a path, so it can't reach anything but a device.
 */
export const DeviceIdSchema = z.string().check(z.regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/));

export const DeviceSchema = z.object({
  id: DeviceIdSchema,
  name: z.string(),
  platform: DevicePlatformSchema,
  /** Like `iOS 27.0` or `Android`. */
  version: z.string(),
  booted: z.boolean(),
});

export type Device = z.infer<typeof DeviceSchema>;

/** What this machine has for each platform, for the panel's empty states and Settings. */
export const DeviceToolsSchema = z.object({
  /** The Xcode developer folder simctl runs from, or why there's none. */
  xcode: z.object({ path: z.optional(z.string()), problem: z.optional(z.string()) }),
  android: z.object({ path: z.optional(z.string()), problem: z.optional(z.string()) }),
  hub: z.object({ version: z.string(), running: z.boolean() }),
});

export type DeviceTools = z.infer<typeof DeviceToolsSchema>;

export const DeviceListSchema = z.object({
  devices: z.array(DeviceSchema),
  tools: DeviceToolsSchema,
});

export type DeviceList = z.infer<typeof DeviceListSchema>;

const point = z.number().check(z.gte(0), z.lte(1));

/**
 * One input the screen sends: touches in 0..1 of the shown frame, keys by `KeyboardEvent.code`
 * (iOS takes keyboard usages, which carry no text) and `key` (Android takes text).
 */
export const DeviceInputSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('touch'),
    phase: z.enum(['begin', 'move', 'end']),
    x: point,
    y: point,
  }),
  z.object({
    type: z.literal('key'),
    phase: z.enum(['down', 'up']),
    code: z.string().check(z.maxLength(32)),
    key: z.string().check(z.maxLength(32)),
  }),
  z.object({ type: z.literal('button'), button: z.enum(['home', 'lock', 'app-switcher']) }),
  z.object({ type: z.literal('rotate') }),
]);

export type DeviceInput = z.infer<typeof DeviceInputSchema>;

/** Pointer moves come a frame at a time, so a batch stays small. */
export const DeviceInputBatchSchema = z.object({
  events: z.array(DeviceInputSchema).check(z.minLength(1), z.maxLength(64)),
});
