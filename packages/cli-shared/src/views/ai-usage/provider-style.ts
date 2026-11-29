import type { ProviderFamily } from '@visor/cli-shared/features/ai-usage/types';
import { providerColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

const STYLES: Partial<Record<ProviderFamily, { icon: string; color: string }>> = {
  'openai-codex': { icon: icons.openai, color: providerColors.codex },
  openai: { icon: icons.openai, color: providerColors.openai },
  'github-copilot': { icon: icons.copilot, color: providerColors['github-copilot'] },
  anthropic: { icon: icons.claude, color: providerColors.anthropic },
  antigravity: { icon: icons.google, color: providerColors.antigravity },
};

/** A provider's mark and colour, or a plain one for providers without their own. */
export const providerStyle = (family: ProviderFamily) =>
  STYLES[family] ?? { icon: icons.gauge, color: providerColors.other };
