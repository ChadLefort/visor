import * as z from 'zod/mini';

export const INSTRUCTIONS_LIMIT = 60_000;

export const INSTRUCTIONS_NAME = 'AGENTS.md';

export const InstructionsChangeSchema = z.strictObject({
  text: z.string().check(z.maxLength(INSTRUCTIONS_LIMIT)),
});

export const INSTRUCTIONS_FILE_STATES = ['ready', 'missing', 'unreadable'] as const;

export type InstructionsFile = {
  name: string;
  path: string;
  target?: string;
  state: (typeof INSTRUCTIONS_FILE_STATES)[number];
  writable: boolean;
  text: string;
  loaded?: string;
};
