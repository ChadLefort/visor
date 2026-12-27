import type { ProviderResult } from '@visor/cli-shared/features/ai-usage/types';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import { usageProblem } from '@visor/shared/models/usage-labels';

export const getProviderStatusMessage = (hex: CliColors, result: ProviderResult) => {
  const messages = {
    'not-configured': { color: hex.muted, text: 'Not configured' },
    error: {
      color: hex.error,
      text: result.errorMessage ? `Error: ${result.errorMessage}` : usageProblem(result),
    },
    success:
      result.limits.length === 0 ? { color: hex.muted, text: result.detail ?? 'Active' } : null,
  };

  return messages[result.status];
};
