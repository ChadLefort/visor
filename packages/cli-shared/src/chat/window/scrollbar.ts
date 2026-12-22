import type { CliColors } from '@visor/cli-shared/theme/colors';

export const scrollbar = (hex: CliColors) => ({
  showArrows: false,
  trackOptions: { backgroundColor: hex.panel, foregroundColor: hex.border },
});
