import type { FC } from 'react';

import type { SettingsGroupProps } from '@/web/settings/draft';
import { ProjectSettings } from '@/web/settings/ProjectSettings';
import '@/web/settings/assets/settings.css';

export const ProjectsStep: FC<SettingsGroupProps> = (group) => (
  <ProjectSettings {...group} editable={false} />
);
