import * as z from 'zod/mini';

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
  // oxlint-disable-next-line visor/comments
  /** Visor carries a skill by this name, which setup copies into the skills directory. */
  bundled: z.boolean(),
  tokens: z.number(),
});

export type SkillInfo = z.infer<typeof SkillInfoSchema>;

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

export const CapabilitiesSchema = z.object({
  tools: z.array(ToolInfoSchema),
  skills: z.array(SkillInfoSchema),
  mcpServers: z.array(McpServerInfoSchema),
  /** Which web keys the backend's environment has, never their values. */
  webKeys: z.object({ brave: z.boolean(), firecrawl: z.boolean() }),
});

export type Capabilities = z.infer<typeof CapabilitiesSchema>;
