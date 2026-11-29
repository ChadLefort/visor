import * as z from 'zod/mini';

import type { PaletteKey } from './appearance/themes';

export const BurdenItemSchema = z.object({ label: z.string(), tokens: z.number() });

export type BurdenItem = z.infer<typeof BurdenItemSchema>;

/** A kind of thing in the context, and what it's made of, largest first. */
export const BurdenPartSchema = z.object({
  label: z.string(),
  tokens: z.number(),
  items: z.array(BurdenItemSchema),
});

export type BurdenPart = z.infer<typeof BurdenPartSchema>;

export const ContextBurdenSchema = z.object({
  tokens: z.number(),
  parts: z.array(BurdenPartSchema),
});

export type ContextBurden = z.infer<typeof ContextBurdenSchema>;

export const BURDEN_TONES: Record<string, PaletteKey> = {
  Instructions: 'blue',
  Tools: 'purple',
  Conversation: 'teal',
};
