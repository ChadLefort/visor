import type { Api, Model, Models } from '@earendil-works/pi-ai';
import type { CompactionSettings } from '@earendil-works/pi-durable';
import { DEFAULT_COMPACTION_POLICY } from '@earendil-works/pi-durable';
import { modelReference } from '@visor/shared/models/model-options';

import type { PlanSignIns } from '~/server/models/model-runtime';

import { earlySummaryStart } from './early-start';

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

  const usual = DEFAULT_COMPACTION_POLICY;
  // oxlint-disable-next-line visor/comments -- Pi Durable's compaction policy
  // Pi Durable counts back from the limit where a chat has to wait, which stays where it is.
  const backgroundTokens = model.contextWindow - usual.reserveTokens - start;

  return backgroundTokens > usual.backgroundTokens
    ? [[modelReference(model.provider, model.id), { backgroundTokens }] as const]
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
  modelOverrides: early ? earlyOverrides(models) : {},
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
