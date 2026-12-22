import type { CliColor, CliColors } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { checkState } from '@visor/shared/github/github';
import type { GithubCheckState, GithubPull } from '@visor/shared/github/github';

const CHECK_ICONS: Record<GithubCheckState, string> = {
  passed: icons.checkmark,
  failed: icons.error,
  running: icons.circle,
  neutral: icons.dash,
  none: icons.dash,
};

const CHECK_COLORS: Record<GithubCheckState, CliColor> = {
  passed: 'success',
  failed: 'error',
  running: 'warn',
  neutral: 'muted',
  none: 'muted',
};

export const mergeableColor = (hex: CliColors, mergeable: GithubPull['mergeable']) => {
  if (mergeable === 'mergeable') return hex.success;

  return mergeable === 'conflicting' ? hex.error : hex.warn;
};

export const checkIcon = (state: GithubCheckState) => CHECK_ICONS[state];

export const checkColor = (hex: CliColors, state: GithubCheckState) => hex[CHECK_COLORS[state]];

export const statusIcon = (status: string, conclusion: string | null): string =>
  checkIcon(checkState(status, conclusion));

export const statusColor = (hex: CliColors, status: string, conclusion: string | null): string =>
  checkColor(hex, checkState(status, conclusion));
