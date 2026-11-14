import * as z from 'zod/mini';

/**
 * Entries in MEMORY.md and USER.md are separated by a blank line, so each reads as its own
 * paragraph.
 */
const BETWEEN_ENTRIES = /\n\s*\n/;

export const entriesOf = (text: string) =>
  text
    .split(BETWEEN_ENTRIES)
    .map((entry) => entry.trim())
    .filter(Boolean);

// A blank line inside an entry would split it, so its lines close up instead.
export const joinEntries = (entries: string[]) =>
  entries.map((entry) => entry.trim().replace(/\n\s*\n/g, '\n')).join('\n\n');

/** The persona and the two memory files, as the Bot pages edit them. */
export const MemoryFilesSchema = z.strictObject({
  soul: z.string(),
  memory: z.string(),
  user: z.string(),
});

export type MemoryFiles = z.infer<typeof MemoryFilesSchema>;

export const MemorySettingsSchema = z.object({
  ...MemoryFilesSchema.shape,
  folder: z.string(),
  limits: z.object({ soul: z.number(), memory: z.number(), user: z.number() }),
});

export type MemorySettings = z.infer<typeof MemorySettingsSchema>;

/** A save names only the files the owner edited, so it never writes over newer entries in the rest. */
export const MemoryChangeSchema = z
  .partial(MemoryFilesSchema)
  .check(z.refine((change) => Object.keys(change).length > 0));
