import * as z from 'zod/mini';

/** The global instructions go into every prompt, so they stay far short of filling one. */
export const INSTRUCTIONS_LIMIT = 60_000;

/** The owner's prompt files beside the database: AGENTS.md goes first, APPEND_SYSTEM.md last. */
export const INSTRUCTIONS_NAMES = ['AGENTS.md', 'APPEND_SYSTEM.md'] as const;

export type InstructionsName = (typeof INSTRUCTIONS_NAMES)[number];

export const InstructionsChangeSchema = z.strictObject({
  name: z.enum(INSTRUCTIONS_NAMES),
  text: z.string().check(z.maxLength(INSTRUCTIONS_LIMIT)),
});

/** One instructions file, as Settings edits it. */
export type InstructionsFile = {
  name: InstructionsName;
  path: string;
  /** Where the file links to, when it's a symbolic link. Saving writes there. */
  target?: string;
  /** Missing until the first save creates it. An unreadable file is left alone. */
  state: 'ready' | 'missing' | 'unreadable';
  writable: boolean;
  text: string;
};
