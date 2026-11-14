import {
  PROVIDER_USAGE_LABELS as LABELS,
  type ProviderUsageFamily,
} from '@visor/shared/models/provider-usage';

import type { ProviderFamily, ProviderResult } from './types';

export type AiUsageProvider = {
  id: string;
  family: ProviderFamily;
  name: string;
};

export const STATIC_USAGE_PROVIDERS = {
  anthropic: { id: 'anthropic', family: 'anthropic', name: LABELS.anthropic },
  'claude-code': { id: 'anthropic-claude-code', family: 'anthropic', name: LABELS['claude-code'] },
  codex: { id: 'codex', family: 'codex', name: LABELS.codex },
  'github-copilot': {
    id: 'github-copilot',
    family: 'github-copilot',
    name: LABELS['github-copilot'],
  },
} as const satisfies Record<ProviderUsageFamily, AiUsageProvider>;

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

export const createHttpErrorResult = (
  provider: AiUsageProvider,
  response: { status: number; statusText: string },
): ProviderResult =>
  createProviderErrorResult(provider, `HTTP ${response.status}: ${response.statusText}`);

export const createNotConfiguredResult = (provider: AiUsageProvider): ProviderResult => ({
  id: provider.id,
  family: provider.family,
  name: provider.name,
  status: 'not-configured',
  limits: [],
});
