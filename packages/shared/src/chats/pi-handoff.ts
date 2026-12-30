import * as z from 'zod/mini';

import { hasRepository, keepsFilesInVm } from './ticket';
import type { Ticket } from './ticket';

export const canForkToPi = (
  ticket: Pick<Ticket, 'kind' | 'repository' | 'workspace' | 'workspaceRuntime'>,
) => hasRepository(ticket) && !keepsFilesInVm(ticket);

export const PI_FORK_WORDS = {
  intro:
    'Copy the current conversation into the Pi CLI. The app keeps running, and changes do not sync back.',
  run: 'Run this on the computer hosting the app, with the Pi CLI installed.',
  separate: 'Pi opens a separate directory, not the task’s checkout. This is not a sandbox.',
  checkout:
    'Before using the task’s checkout, stop the task in the app and verify its work and cleanup have finished. Don’t let both sessions write there.',
} as const;

export const PiForkSchema = z.object({
  id: z.string().check(z.regex(/^[a-f0-9]{64}$/)),
  messageCount: z.int().check(z.gt(0)),
  command: z.string(),
});

export type PiFork = z.infer<typeof PiForkSchema>;
