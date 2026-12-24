import type { SetupStepId } from '@visor/shared/setup/steps';

import type { SettingsGroupProps } from '../settings/draft';

export type StepProps = SettingsGroupProps & {
  onEdit: (step: SetupStepId) => void;
};
