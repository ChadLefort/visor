import type { CliColors } from '@visor/cli-shared/theme/colors';

export const getPortColor = (hex: CliColors, port: number): string => {
  if (port >= 3000 && port <= 3999) return hex.primary;

  if (port >= 8000 && port <= 8999) return hex.warn;

  return hex.secondary;
};
