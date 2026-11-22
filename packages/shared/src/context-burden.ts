import * as z from 'zod/mini';

import type { PaletteKey } from './appearance/themes';

/** One thing in a conversation's context, in estimated tokens. */
export const BurdenItemSchema = z.object({ label: z.string(), tokens: z.number() });

export type BurdenItem = z.infer<typeof BurdenItemSchema>;

/** A kind of thing in the context, and what it's made of, largest first. */
export const BurdenPartSchema = z.object({
  label: z.string(),
  tokens: z.number(),
  items: z.array(BurdenItemSchema),
});

export type BurdenPart = z.infer<typeof BurdenPartSchema>;

/** What a conversation's context holds, by part, adding up to `tokens`. */
export const ContextBurdenSchema = z.object({
  tokens: z.number(),
  parts: z.array(BurdenPartSchema),
});

export type ContextBurden = z.infer<typeof ContextBurdenSchema>;

/** Each part's colour in the bar and beside its name, by the label the server gives it. */
export const BURDEN_TONES: Record<string, PaletteKey> = {
  Instructions: 'blue',
  Tools: 'purple',
  Conversation: 'teal',
};
