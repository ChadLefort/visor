import * as z from 'zod/mini';

import { MessageImagesSchema } from '../images/attachments';
import { ModelChoiceSchema } from '../models/model-options';
import { ShellCommandSchema } from '../terminal/shell-command';
import { AmountSchema } from '../wire';
import { ClaudeArtifactSchema } from './artifacts';
import { RunRowSchema, WorkflowContextSchema } from './ticket';

export const LiveToolSchema = z.object({
  id: z.string(),
  name: z.string(),
  arguments: z.string(),
  output: z.string(),
});

export type LiveTool = z.infer<typeof LiveToolSchema>;

export const WORKFLOW_OUTCOMES = ['switched', 'started', 'kept', 'needs-project'] as const;

export const WorkflowNoteSchema = z.object({
  id: z.string(),
  name: z.string(),
  outcome: z.enum(WORKFLOW_OUTCOMES),
});

type NoteWords = { before?: string; named: boolean; after?: string };

const NOW_FOLLOWS: NoteWords = { before: 'Now follows ', named: true };

export const WORKFLOW_NOTE_WORDS: Record<(typeof WORKFLOW_OUTCOMES)[number], NoteWords> = {
  switched: NOW_FOLLOWS,
  started: NOW_FOLLOWS,
  'needs-project': { named: true, after: ' needs a project here' },
  kept: { before: 'Its workflow can no longer change', named: false },
};

export const SendOutcomeSchema = z.object({
  ids: z.array(z.string()),
  switched: z.optional(ModelChoiceSchema),
  workflow: z.optional(WorkflowNoteSchema),
});

export type SendOutcome = z.infer<typeof SendOutcomeSchema>;

export const CouncilReportSchema = z.object({ run: z.string(), name: z.string() });

export type CouncilReport = z.infer<typeof CouncilReportSchema>;

export const MessageSchema = z.object({
  id: z.string(),
  role: z.enum(['user', 'assistant', 'tool', 'system']),
  text: z.string(),
  sendOutcome: z.optional(SendOutcomeSchema),
  reportOnly: z.optional(z.literal(true)),
  shell: z.optional(ShellCommandSchema),
  toolName: z.optional(z.string()),
  toolCallId: z.optional(z.string()),
  toolPhase: z.optional(z.enum(['call', 'result'])),
  toolArguments: z.optional(z.string()),
  toolEdit: z.optional(z.object({ patch: z.string(), line: z.optional(z.number()) })),
  source: z.optional(z.enum(['workflow', 'agent'])),
  workflow: z.optional(WorkflowContextSchema),
  agent: z.optional(z.string()),
  instance: z.optional(z.string()),
  run: z.optional(RunRowSchema),
  council: z.optional(CouncilReportSchema),
  error: z.optional(z.boolean()),
  images: z.optional(MessageImagesSchema),
  artifacts: z.optional(z.array(ClaudeArtifactSchema)),
  thinking: z.optional(z.string()),
});

export type Message = z.infer<typeof MessageSchema>;

export const PendingMessageSchema = z.object({
  id: z.string(),
  sendOutcome: z.optional(SendOutcomeSchema),
  text: z.string(),
  images: AmountSchema,
  mode: z.enum(['steer', 'followUp']),
});

export type PendingMessage = z.infer<typeof PendingMessageSchema>;
