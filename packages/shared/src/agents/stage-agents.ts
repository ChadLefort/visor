import * as z from 'zod/mini';

import { StageSchema } from '../chats/ticket';
import { LiveToolSchema, MessageSchema } from '../chats/transcript';
import { ThinkingLevelSchema } from '../models/model-options';

export const AGENT_COLORS = [
  'red',
  'orange',
  'yellow',
  'green',
  'cyan',
  'teal',
  'blue',
  'purple',
  'magenta',
  'gray',
] as const;

export type AgentColor = (typeof AGENT_COLORS)[number];

export const STAGE_AGENT_ROLES = ['investigator', 'reviewer', 'implementer'] as const;

const StageAgentRecordSchema = z.object({
  id: z.string(),
  stage: z.optional(StageSchema),
  role: z.enum(STAGE_AGENT_ROLES),
  assignment: z.string(),
  agentName: z.optional(z.string()),
  /** From the agent's frontmatter: a One Dark color name and a Nerd Font glyph. */
  color: z.optional(z.enum(AGENT_COLORS)),
  icon: z.optional(z.string()),
  model: z.optional(z.string()),
  thinking: z.optional(ThinkingLevelSchema),
  status: z.enum(['running', 'reported', 'blocked']),
  summary: z.optional(z.string()),
  background: z.optional(z.boolean()),
  /** A member of this council run: the Council panel shows it, not Agents. */
  council: z.optional(z.string()),
  todo: z.optional(z.string()),
});

export type StageAgentRecord = z.infer<typeof StageAgentRecordSchema>;

export const StageAgentProgressSchema = z.extend(StageAgentRecordSchema, {
  statusLabel: z.string(),
});

export type StageAgentProgress = z.infer<typeof StageAgentProgressSchema>;

export const AGENT_POLL_MS = 1500;

export const AgentTranscriptSchema = z.object({
  agent: StageAgentProgressSchema,
  messages: z.array(MessageSchema),
  partial: z.string(),
  tools: z.array(LiveToolSchema),
});

export type AgentTranscript = z.infer<typeof AgentTranscriptSchema>;
