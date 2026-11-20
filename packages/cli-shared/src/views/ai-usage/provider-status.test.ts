import { describe, expect, it } from 'bun:test';

import type { ProviderResult } from '@visor/cli-shared/features/ai-usage/types';
import { currentColors } from '@visor/cli-shared/theme/colors';
import { getProviderStatusMessage } from '@visor/cli-shared/views/ai-usage/provider-status';

const hex = currentColors();

const makeResult = (overrides: Partial<ProviderResult>): ProviderResult => ({
  id: 'openai-codex',
  family: 'openai-codex',
  name: 'ChatGPT (Codex sign-in)',
  status: 'success',
  limits: [],
  ...overrides,
});

describe('getProviderStatusMessage', () => {
  it('returns not-configured messaging', () => {
    expect(getProviderStatusMessage(hex, makeResult({ status: 'not-configured' }))).toEqual({
      color: hex.muted,
      text: 'Not configured',
    });
  });

  it('returns error messaging with fallback text', () => {
    expect(getProviderStatusMessage(hex, makeResult({ status: 'error' }))).toEqual({
      color: hex.error,
      text: 'Error: Unknown error',
    });

    expect(
      getProviderStatusMessage(hex, makeResult({ status: 'error', errorMessage: 'No token' })),
    ).toEqual({
      color: hex.error,
      text: 'Error: No token',
    });
  });

  it('returns success messaging only when no limits are available', () => {
    expect(getProviderStatusMessage(hex, makeResult({ detail: 'Ready' }))).toEqual({
      color: hex.muted,
      text: 'Ready',
    });
    expect(getProviderStatusMessage(hex, makeResult({}))).toEqual({
      color: hex.muted,
      text: 'Active',
    });
    expect(
      getProviderStatusMessage(
        hex,
        makeResult({ limits: [{ label: 'Daily', percentage: 50, resetAt: null }] }),
      ),
    ).toBeNull();
  });
});
