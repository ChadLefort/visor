import * as z from 'zod/mini';

export const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;

export const ThinkingLevelSchema = z.enum(THINKING_LEVELS);

export type ThinkingLevel = z.infer<typeof ThinkingLevelSchema>;

export const ModelOptionSchema = z.object({
  provider: z.string(),
  id: z.string(),
  name: z.string(),
  contextWindow: z.nullable(z.number().check(z.gt(0))),
  thinkingLevels: z.array(ThinkingLevelSchema),
  /** Whether the model has a fast mode: quicker answers for about twice the usage. */
  fast: z.optional(z.boolean()),
});

export type ModelOption = z.infer<typeof ModelOptionSchema>;

export const AgentSettingsSchema = z.object({
  provider: z.string().check(z.minLength(1), z.maxLength(100)),
  modelId: z.string().check(z.minLength(1), z.maxLength(200)),
  thinkingLevel: ThinkingLevelSchema,
  fast: z.optional(z.boolean()),
});

export type AgentSettings = z.infer<typeof AgentSettingsSchema>;

/** A model to use; without a thinking level, the instance running it picks one the model has. */
export const ModelChoiceSchema = z.object({
  provider: AgentSettingsSchema.shape.provider,
  modelId: AgentSettingsSchema.shape.modelId,
  thinkingLevel: z.optional(ThinkingLevelSchema),
});

export type ModelChoice = z.infer<typeof ModelChoiceSchema>;

export const modelReference = (provider: string, modelId: string, thinkingLevel?: ThinkingLevel) =>
  `${provider}/${modelId}${thinkingLevel ? `:${thinkingLevel}` : ''}`;

const isLevel = (value: string): value is ThinkingLevel =>
  THINKING_LEVELS.some((level) => level === value);

export const parseModelReference = (token: string) => {
  const text = token.replace(/^@/, '');
  const slash = text.indexOf('/');

  if (slash <= 0 || slash === text.length - 1) return undefined;

  const provider = text.slice(0, slash);
  const rest = text.slice(slash + 1);
  const colon = rest.lastIndexOf(':');
  const level = colon > 0 ? rest.slice(colon + 1) : '';

  return isLevel(level)
    ? { provider, modelId: rest.slice(0, colon), thinkingLevel: level }
    : { provider, modelId: rest };
};
