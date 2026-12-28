import * as z from 'zod/mini';

import { WebUrlSchema } from '../wire';

export const NewReleaseSchema = z.object({
  title: z.string(),
  url: WebUrlSchema,
  command: z.optional(z.string()),
  update: z.optional(z.enum(['one', 'all'])),
});

export type NewRelease = z.infer<typeof NewReleaseSchema>;

const MachineStateSchema = z.enum([
  'waiting',
  'updating',
  'updated',
  'failed',
  'behind',
  'skipped',
]);

export type MachineState = z.infer<typeof MachineStateSchema>;

export const UpdatesSchema = z.object({
  running: z.boolean(),
  summary: z.object({ complete: z.boolean(), title: z.string(), detail: z.string() }),
  machines: z.array(
    z.object({
      url: z.string(),
      state: MachineStateSchema,
      note: z.string(),
      progress: z.optional(z.number()),
      command: z.optional(z.string()),
    }),
  ),
});

export type Updates = z.infer<typeof UpdatesSchema>;

export const UPDATE_WORDS = {
  one: 'Update',
  all: 'Update all',
  running: 'Updating…',
  about:
    'Updates each instance to the latest release, one at a time and this one last. Conversations that are running carry on after the restart.',
  closes: 'This window closes for a moment to install it, and opens again by itself.',
  copy: 'Copy command',
  copied: 'Copied',
  failed: 'Couldn’t start the update',
};

export const UPDATE_EVERY_MS = { running: 1000, idle: 15_000 };

export const RELEASE_CHECK = {
  label: 'Say when a new version is out',
  note: 'Asks GitHub for the latest release when Visor starts and once a day.',
  link: "What's new",
};
