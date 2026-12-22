import * as z from 'zod/mini';

import { SkillCheckSchema } from '../setup/setup';

export const ToolInfoSchema = z.object({
  name: z.string(),
  description: z.string(),
  /** Stages or other tools depend on it, so it stays on. */
  required: z.boolean(),
  deferred: z.boolean(),
  tokens: z.number(),
});

export type ToolInfo = z.infer<typeof ToolInfoSchema>;

export const SkillInfoSchema = z.object({
  name: z.string(),
  description: z.string(),
  path: z.string(),
  /** The skill's own frontmatter keeps it out of the agent's list. */
  manualOnly: z.boolean(),
  bundled: z.boolean(),
  tokens: z.number(),
});

export type SkillInfo = z.infer<typeof SkillInfoSchema>;

export const FIRST_SENTENCE = /^[\s\S]*?[.!?](?=\s|$)/;

export const summary = (description: string) =>
  FIRST_SENTENCE.exec(description)?.[0] ?? description;

export const SkillSlashOnlySchema = z.strictObject({
  name: z.string().check(z.minLength(1), z.maxLength(200)),
  slashOnly: z.boolean(),
});

export const McpServerInfoSchema = z.object({
  name: z.string(),
  description: z.string(),
  transport: z.enum(['stdio', 'http']),
  status: z.enum(['connecting', 'connected', 'error', 'off']),
  tools: z.number(),
  error: z.optional(z.string()),
});

export type McpServerInfo = z.infer<typeof McpServerInfoSchema>;

export const MCP_CONNECTING_POLL_MS = 2000;

export const MCP_STATUS_WORDS: Record<McpServerInfo['status'], string> = {
  connecting: 'Connecting…',
  connected: 'Connected',
  error: "Couldn't connect",
  off: 'Off',
};

export const CapabilitiesSchema = z.object({
  tools: z.array(ToolInfoSchema),
  skills: z.array(SkillInfoSchema),
  bundledSkills: z.optional(z.array(SkillCheckSchema)),
  mcpServers: z.array(McpServerInfoSchema),
  /** Which web keys the backend's environment has, never their values. */
  webKeys: z.object({ brave: z.boolean(), firecrawl: z.boolean() }),
});

export type Capabilities = z.infer<typeof CapabilitiesSchema>;
