import {
  type PiUsageFamily,
  PROVIDER_USAGE_LABELS as LABELS,
} from '@visor/shared/models/provider-usage';

import type { ProviderFamily, ProviderResult } from './types';

export type AiUsageProvider = {
  id: string;
  family: ProviderFamily;
  name: string;
};

/** The accounts visor reads itself, apart from pi-usage's. */
export const STATIC_USAGE_PROVIDERS = {
  anthropic: { id: 'anthropic', family: 'anthropic', name: LABELS.anthropic },
  'claude-code': { id: 'anthropic-claude-code', family: 'anthropic', name: LABELS['claude-code'] },
} as const satisfies Record<'anthropic' | 'claude-code', AiUsageProvider>;

/** A provider pi-usage reads, by its Pi id. */
export const piUsageProvider = (family: PiUsageFamily): AiUsageProvider => ({
  id: family,
  family,
  name: LABELS[family],
});

export const createProviderErrorResult = (
  provider: AiUsageProvider,
  errorMessage: string,
): ProviderResult => ({
  id: provider.id,
  family: provider.family,
  name: provider.name,
  status: 'error',
  limits: [],
  errorMessage,
});

export const createNotConfiguredResult = (provider: AiUsageProvider): ProviderResult => ({
  id: provider.id,
  family: provider.family,
  name: provider.name,
  status: 'not-configured',
  limits: [],
});
