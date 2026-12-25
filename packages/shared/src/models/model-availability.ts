import * as z from 'zod/mini';

import type { NeedsYouItem } from '../needs-you/needs-you';
import { AgentSettingsSchema, modelReference } from './model-options';
import { usageAccountLabel } from './provider-usage';

/**
 * A model Visor can't run. `missing` isn't in the catalog: its provider is signed out or no longer
 * offers it. `refused` is listed, but the provider turned a run down for the plan, subscription or
 * permissions.
 */
export const ModelMarkSchema = z.object({
  provider: z.string(),
  modelId: z.string(),
  kind: z.enum(['missing', 'refused']),
  reason: z.string(),
  since: z.string(),
});

export type ModelMark = z.infer<typeof ModelMarkSchema>;

export const FALLBACK_VIEWS = ['cron', 'heartbeat', 'voice', 'memory', 'models'] as const;

const ModelNameSchema = z.object({ provider: z.string(), modelId: z.string(), name: z.string() });

/**
 * Something that runs on its own whose model couldn't run: it ran on the default model instead, or,
 * with no `ranOn`, the default couldn't run either and it stopped.
 */
export const ModelFallbackSchema = z.object({
  source: z.string(),
  label: z.string(),
  view: z.enum(FALLBACK_VIEWS),
  model: ModelNameSchema,
  kind: ModelMarkSchema.shape.kind,
  reason: z.string(),
  since: z.string(),
  ranOn: z.optional(ModelNameSchema),
});

export type ModelFallback = z.infer<typeof ModelFallbackSchema>;

export const ModelAvailabilitySchema = z.object({
  marks: z.array(ModelMarkSchema),
  fallbacks: z.array(ModelFallbackSchema),
});

export type ModelAvailability = z.infer<typeof ModelAvailabilitySchema>;

export const ModelRetrySchema = z.strictObject({
  provider: AgentSettingsSchema.shape.provider,
  modelId: AgentSettingsSchema.shape.modelId,
});

export const NO_MODEL_ACCOUNT = 'No model account is signed in.';

export const PROVIDER_SIGN_IN = 'Sign in under Settings, Providers.';

export const signedOut = (catalog: { runnable?: readonly string[] } | undefined) =>
  catalog?.runnable?.length === 0;

export const MODEL_MISSING = "{provider} isn't signed in here, or no longer offers it";

export const missingReason = (provider: string) =>
  MODEL_MISSING.replace('{provider}', () => usageAccountLabel(provider));

export const refusedReason = (provider: string, why: string) =>
  `${usageAccountLabel(provider)} refused it (${why})`;

export const markFor = (
  marks: readonly ModelMark[] | undefined,
  model: { provider: string; modelId: string },
) => marks?.find((mark) => mark.provider === model.provider && mark.modelId === model.modelId);

export type Unavailable = Pick<ModelMark, 'kind' | 'reason'>;

/** `runnable` comes before the picker's own filter, so a model the picker leaves out is only "Not listed", never unavailable. */
export const unavailableModel = (
  model: { provider: string; modelId: string } | undefined,
  marks: readonly ModelMark[] | undefined,
  runnable?: readonly string[],
): Unavailable | undefined => {
  if (!model) return undefined;

  const mark = markFor(marks, model);

  if (mark?.kind === 'refused') return { kind: mark.kind, reason: mark.reason };

  return runnable && !runnable.includes(modelReference(model.provider, model.modelId))
    ? { kind: 'missing', reason: missingReason(model.provider) }
    : undefined;
};

export const fallbackNote = (
  fallback: Pick<ModelFallback, 'model' | 'reason'>,
  ranOn: { name: string },
) => `Ran on ${ranOn.name} because ${fallback.model.name} is unavailable: ${fallback.reason}.`;

export const fallbackPath = ({ view, label }: Pick<ModelFallback, 'view' | 'label'>) => {
  if (view === 'cron') return `/bot?q=${encodeURIComponent(label)}`;

  return {
    heartbeat: '/bot/heartbeat',
    voice: '/bot/connectors',
    memory: '/settings/memory',
    models: '/settings/models',
  }[view];
};

// The reason is part of the id, so a new reason is news again and the same one isn't.
const fallbackId = (fallback: ModelFallback) =>
  `model:${fallback.source}:${modelReference(fallback.model.provider, fallback.model.modelId)}:${fallback.ranOn ? 'ran' : 'stopped'}:${fallback.reason}`;

export const fallbackNotice = (fallback: ModelFallback) => ({
  id: fallbackId(fallback),
  title: fallback.ranOn
    ? `${fallback.label} ran on ${fallback.ranOn.name}`
    : `${fallback.label} didn't run`,
  body: fallback.ranOn
    ? `${fallback.model.name} is unavailable: ${fallback.reason}.`
    : `${fallback.model.name} is unavailable: ${fallback.reason}. Your default model is unavailable too.`,
  path: fallbackPath(fallback),
});

export const modelNeeds = (fallbacks: readonly ModelFallback[] | undefined): NeedsYouItem[] =>
  (fallbacks ?? []).map((fallback) => ({
    id: fallbackId(fallback),
    kind: 'model',
    state: fallback.ranOn ? 'model' : 'failing',
    label: fallback.label,
    title: `${fallback.model.name} is unavailable`,
    action: 'Pick another model',
    reason: fallback.ranOn
      ? `Running on ${fallback.ranOn.name} · ${fallback.reason}`
      : `Stopped, the default model is unavailable too · ${fallback.reason}`,
    target: { kind: 'model', view: fallback.view, label: fallback.label },
    pulls: [],
  }));
