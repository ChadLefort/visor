import type { Api, Model, Models } from '@earendil-works/pi-ai';
import type { CompactionPolicy, CompactionSettings } from '@earendil-works/pi-durable';
import { DEFAULT_COMPACTION_POLICY } from '@earendil-works/pi-durable';
import { modelReference } from '@visor/shared/models/model-options';

import type { PlanSignIns } from '~/server/models/model-runtime';

import { earlySummaryStart } from './early-start';

// oxlint-disable-next-line visor/comments -- Anthropic asks for 16k to 64k, and Pi caps a summary at 80% of the reserve
// Opus 5.6 can end without a summary under Pi's default cap of 13k tokens. This one allows 64k.
const LONG_SUMMARIES = { reserveTokens: 80_000 };

const MODEL_OVERRIDES: Readonly<Record<string, Partial<CompactionPolicy>>> = {
  'anthropic/claude-opus-5-6': LONG_SUMMARIES,
  'claude-code/claude-opus-5-6': LONG_SUMMARIES,
};

type CompactedModels = Pick<Models, 'getModels' | 'getProvider'> & PlanSignIns;

const onPlan = (models: CompactedModels, provider: string) => {
  const auth = models.getProvider(provider)?.auth;

  // oxlint-disable-next-line visor/comments -- Pi's record of a sign-in can be older than the sign-in
  // Codex takes only a plan, so it counts as one before Pi reads the sign-in again.
  if (auth?.oauth?.isSubscription && !auth.apiKey) return true;

  return models.isUsingSubscription?.(provider) === true;
};

const startEarly = (model: Model<Api>, billedPerToken: boolean) => {
  const start = earlySummaryStart(model, billedPerToken);

  if (start === undefined) return [];

  const key = modelReference(model.provider, model.id);
  const usual = { ...DEFAULT_COMPACTION_POLICY, ...MODEL_OVERRIDES[key] };
  // oxlint-disable-next-line visor/comments -- Pi Durable's compaction policy
  // Pi Durable counts back from the limit where a chat has to wait, which stays where it is.
  const backgroundTokens = model.contextWindow - usual.reserveTokens - start;

  return backgroundTokens > usual.backgroundTokens
    ? [[key, { ...MODEL_OVERRIDES[key], backgroundTokens }] as const]
    : [];
};

const earlyOverrides = (models: CompactedModels) =>
  Object.fromEntries(
    models.getModels().flatMap((model) => startEarly(model, !onPlan(models, model.provider))),
  );

export const compactionSettings = (
  models: CompactedModels,
  early: boolean,
): CompactionSettings => ({
  enabled: true,
  modelOverrides: early ? { ...MODEL_OVERRIDES, ...earlyOverrides(models) } : MODEL_OVERRIDES,
});

export const createEarlySummaries = (initial?: boolean) => {
  let current = initial;

  return {
    on: () => current !== false,
    apply: (settings: { summarizeEarly?: boolean }) => {
      current = settings.summarizeEarly;
    },
  };
};
