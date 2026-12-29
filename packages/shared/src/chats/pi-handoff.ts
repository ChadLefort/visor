import * as z from 'zod/mini';

import { isTaskKey } from '../tasks/local-tasks';
import { isDateString } from '../wire';
import { hasRepository, keepsFilesInVm } from './ticket';
import type { Ticket } from './ticket';

export const canForkToPi = (
  ticket: Pick<Ticket, 'kind' | 'repository' | 'workspace' | 'workspaceRuntime'>,
) => hasRepository(ticket) && !keepsFilesInVm(ticket);

export const PI_FORK_WORDS = {
  intro:
    'Copy the current conversation into the Pi CLI. The app keeps running, and changes do not sync back.',
  changed: 'The conversation changed. Refresh to copy its latest state.',
  run: 'Run this on the computer hosting the app, with the Pi CLI installed.',
  separate: 'Pi opens a separate directory, not the task’s checkout. This is not a sandbox.',
  checkout:
    'Before using the task’s checkout, stop the task in the app and verify its work and cleanup have finished. Don’t let both sessions write there.',
} as const;

const IdentifierSchema = z.string().check(z.regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,159}$/));
const HashSchema = z.string().check(z.regex(/^[a-f0-9]{64}$/));
const CountSchema = z.int().check(z.gt(0));

export const PiForkInputSchema = z.strictObject({
  requestId: IdentifierSchema,
  checkpointId: IdentifierSchema,
});

export type PiForkInput = z.infer<typeof PiForkInputSchema>;

export const PiForkSchema = z.object({
  id: IdentifierSchema,
  ticketKey: z.string().check(z.refine(isTaskKey)),
  checkpointId: IdentifierSchema,
  createdAt: z.string().check(z.refine(isDateString)),
  contextScope: z.literal('main-current-context'),
  messageCount: CountSchema,
  sha256: HashSchema,
  bytes: CountSchema,
});

export type PiFork = z.infer<typeof PiForkSchema>;

export const PiForkRejectionSchema = z.strictObject({
  kind: z.literal('rejected'),
  code: z.literal('STALE_CHECKPOINT'),
  requestId: IdentifierSchema,
  checkpointId: IdentifierSchema,
});

export type PiForkRejection = z.infer<typeof PiForkRejectionSchema>;

export const PiForkResultSchema = z.union([PiForkSchema, PiForkRejectionSchema]);

export type PiForkResult = z.infer<typeof PiForkResultSchema>;

export const PiForkPreparationSchema = z.strictObject({ checkpointId: IdentifierSchema });

export type PiForkPreparation = z.infer<typeof PiForkPreparationSchema>;

export const PiForkCommandSchema = z.strictObject({
  forkId: IdentifierSchema,
  cwd: z.string().check(
    z.startsWith('/'),
    z.maxLength(4096),
    z.refine((cwd) => !cwd.includes('\0')),
  ),
  command: z.string().check(
    z.maxLength(16_384),
    z.refine((command) => !command.includes('\0')),
  ),
  contextOnly: z.literal(true),
});

export type PiForkCommand = z.infer<typeof PiForkCommandSchema>;
