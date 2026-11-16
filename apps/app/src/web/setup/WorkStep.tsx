import type { FC } from 'react';

import { BackgroundSettings } from '@/web/settings/appearance/BackgroundSettings';
import type { SettingsGroupProps } from '@/web/settings/draft';
import { DefaultModeField } from '@/web/settings/WorkflowSettings';
import '@/web/settings/assets/settings.css';

export const WorkStep: FC<SettingsGroupProps> = (group) => (
  <>
    <div className="settings-section">
      <DefaultModeField {...group} />
    </div>
    <BackgroundSettings />
  </>
);
