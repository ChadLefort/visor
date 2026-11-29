import * as z from 'zod/mini';

export const INSTRUCTIONS_LIMIT = 60_000;

export const INSTRUCTIONS_NAMES = ['AGENTS.md'] as const;

export type InstructionsName = (typeof INSTRUCTIONS_NAMES)[number];

export const InstructionsChangeSchema = z.strictObject({
  name: z.enum(INSTRUCTIONS_NAMES),
  text: z.string().check(z.maxLength(INSTRUCTIONS_LIMIT)),
});

export type InstructionsFile = {
  name: InstructionsName;
  path: string;
  target?: string;
  state: 'ready' | 'missing' | 'unreadable';
  writable: boolean;
  text: string;
  loaded?: string;
};
