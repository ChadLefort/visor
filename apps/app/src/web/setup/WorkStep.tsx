import type { FC } from 'react';

import { BackgroundSettings } from '@/web/settings/appearance/BackgroundSettings';
import type { SettingsGroupProps } from '@/web/settings/draft';
import { ProjectSettings } from '@/web/settings/ProjectSettings';
import { DefaultModeField } from '@/web/settings/WorkflowSettings';
import '@/web/settings/assets/settings.css';

export const WorkStep: FC<SettingsGroupProps> = (group) => (
  <>
    <ProjectSettings {...group} editable={false} />
    <fieldset className="settings-section">
      <legend>How tasks run</legend>
      <p className="settings-section-description">
        In either mode, Visor never merges a pull request or pushes the default branch. In Jira it
        only moves a ticket, by default once it hands off a pull request.
      </p>
      <DefaultModeField {...group} />
    </fieldset>
    <BackgroundSettings />
  </>
);
