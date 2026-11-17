import * as z from 'zod/mini';

/** The global instructions go into every prompt, so they stay far short of filling one. */
export const INSTRUCTIONS_LIMIT = 60_000;

/** The owner's prompt file beside the database, which goes first in every conversation. */
export const INSTRUCTIONS_NAMES = ['AGENTS.md'] as const;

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
  /** In a project, the file Visor loads from its root while this one is missing. */
  loaded?: string;
};
