import * as z from 'zod/mini';

const TextSchema = z.string().check(z.minLength(1), z.maxLength(4096));

export const PinSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('item'), key: TextSchema }),
  z.object({ kind: z.literal('project'), path: TextSchema }),
]);

export type Pin = z.infer<typeof PinSchema>;

export const PinInputSchema = z.object({ pin: PinSchema, pinned: z.boolean() });

export type PinInput = z.infer<typeof PinInputSchema>;

export const pinKey = (pin: Pin) => (pin.kind === 'project' ? `project:${pin.path}` : pin.key);

export const samePin = (a: Pin, b: Pin) =>
  a.kind === 'item'
    ? b.kind === 'item' && a.key === b.key
    : b.kind === 'project' && a.path === b.path;

export const isPinned = (holder: { pins?: readonly Pin[] } | undefined, pin: Pin) =>
  Boolean(holder?.pins?.some((existing) => samePin(existing, pin)));
