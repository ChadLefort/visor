import type { ProviderFamily } from '@visor/cli-shared/features/ai-usage/types';
import { providerColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

export const providerStyles: Record<ProviderFamily, { icon: string; color: string }> = {
  codex: { icon: icons.openai, color: providerColors.codex },
  'github-copilot': { icon: icons.copilot, color: providerColors['github-copilot'] },
  anthropic: { icon: icons.claude, color: providerColors.anthropic },
};
