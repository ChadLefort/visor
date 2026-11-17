import * as z from 'zod/mini';

import { LiveToolSchema, MessageSchema, StageSchema, ThinkingLevelSchema } from './types';

/** Agent frontmatter `color` names, drawn from the One Dark palette. */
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

export const StageAgentProgressSchema = z.object({
  id: z.string(),
  /** The stage its item was in when it started; none outside staged work. */
  stage: z.optional(StageSchema),
  role: z.enum(['investigator', 'reviewer', 'implementer']),
  assignment: z.string(),
  agentName: z.optional(z.string()),
  /** From the agent's frontmatter: a One Dark color name and a Nerd Font glyph. */
  color: z.optional(z.enum(AGENT_COLORS)),
  icon: z.optional(z.string()),
  model: z.optional(z.string()),
  thinking: z.optional(ThinkingLevelSchema),
  status: z.enum(['running', 'reported', 'blocked']),
  summary: z.optional(z.string()),
  /** Works on its own; its report arrives in the conversation as a message. */
  background: z.optional(z.boolean()),
  /** A member of this council run: the Council panel shows it, not Agents. */
  council: z.optional(z.string()),
});

export type StageAgentProgress = z.infer<typeof StageAgentProgressSchema>;

/** A subagent's own conversation, opened from the primary conversation. */
export const AgentTranscriptSchema = z.object({
  agent: StageAgentProgressSchema,
  messages: z.array(MessageSchema),
  /** Older messages than these exist, so the first one shown isn't the assignment. */
  earlier: z.optional(z.literal(true)),
  partial: z.string(),
  tools: z.array(LiveToolSchema),
});

export type AgentTranscript = z.infer<typeof AgentTranscriptSchema>;
