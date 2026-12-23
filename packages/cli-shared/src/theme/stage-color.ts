import { STAGE_COLORS } from '@visor/shared/appearance/stage-colors';
import type { WorkStage } from '@visor/shared/github/work-stage';

import { currentTheme, useThemeStore } from './appearance';

export const useStageColor = () => {
  const { palette } = currentTheme(useThemeStore((state) => state.appearance));

  return (stage: WorkStage) => palette[STAGE_COLORS[stage]];
};
