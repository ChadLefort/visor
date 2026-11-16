import * as z from 'zod/mini';

import type { NeedsYouItem } from '../needs-you';
import { AgentSettingsSchema } from '../types';

const PROVIDER_LABELS = new Map([
  ['openai', 'OpenAI'],
  ['openai-codex', 'OpenAI'],
  ['anthropic', 'Anthropic'],
  ['claude-code', 'Claude Code'],
  ['github-copilot', 'GitHub Copilot'],
]);

/** A provider as the owner knows it, with OpenAI's API and Codex sign-ins as one. */
export const providerLabel = (provider: string) => PROVIDER_LABELS.get(provider) ?? provider;

/**
 * A model Visor can't run. `missing` isn't in the catalog: its provider is signed out or no longer
 * offers it. `refused` is listed, but the provider turned a run down for the plan, subscription or
 * permissions.
 */
export const ModelMarkSchema = z.object({
  provider: z.string(),
  modelId: z.string(),
  kind: z.enum(['missing', 'refused']),
  /** Why, as the owner reads it, like "OpenAI refused it (subscription)". */
  reason: z.string(),
  since: z.string(),
});

export type ModelMark = z.infer<typeof ModelMarkSchema>;

/** Where the owner picks another model for something that runs on its own. */
export const FALLBACK_VIEWS = ['cron', 'heartbeat', 'voice', 'memory', 'models'] as const;

const ModelNameSchema = z.object({ provider: z.string(), modelId: z.string(), name: z.string() });

/**
 * Something that runs on its own whose model couldn't run: it ran on the default model instead, or,
 * with no `ranOn`, the default couldn't run either and it stopped.
 */
export const ModelFallbackSchema = z.object({
  /** What fell back, like `cron:<id>`, `heartbeat` or `discord`. */
  source: z.string(),
  /** Its name, like the cron's. */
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

/** A refused model the owner wants tried again. */
export const ModelRetrySchema = z.strictObject({
  provider: AgentSettingsSchema.shape.provider,
  modelId: AgentSettingsSchema.shape.modelId,
});

/** Why a model that isn't in the catalog can't run. */
export const missingReason = (provider: string) =>
  `${providerLabel(provider)} isn't signed in here, or no longer offers it`;

/** Why a provider turned a model down, by what it said: the plan, access, and so on. */
export const refusedReason = (provider: string, why: string) =>
  `${providerLabel(provider)} refused it (${why})`;

export const modelReference = (model: { provider: string; modelId: string }) =>
  `${model.provider}/${model.modelId}`;

/** The mark on a model, if it has one. */
export const markFor = (
  marks: readonly ModelMark[] | undefined,
  model: { provider: string; modelId: string },
) => marks?.find((mark) => mark.provider === model.provider && mark.modelId === model.modelId);

/** What the transcript says when a run went to the default model instead. */
export const fallbackNote = (
  fallback: Pick<ModelFallback, 'model' | 'reason'>,
  ranOn: { name: string },
) => `Ran on ${ranOn.name} because ${fallback.model.name} is unavailable: ${fallback.reason}.`;

/** The page where the owner picks another model for it. */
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
  `model:${fallback.source}:${modelReference(fallback.model)}:${fallback.ranOn ? 'ran' : 'stopped'}:${fallback.reason}`;

/** A fallback as a notification: what ran on what, or what stopped, and why. */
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

/** One Needs you row for each thing running on the default model, or stopped, until it's fixed. */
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
