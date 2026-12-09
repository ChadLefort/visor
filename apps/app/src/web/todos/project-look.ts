import type { Project } from '@visor/shared/projects/projects';

import { projectStyle } from '~/web/chats/projects/project-style';

export const projectTint = (project?: Project) =>
  project?.color && project.color !== 'default'
    ? { 'data-colored': true, style: projectStyle(project) }
    : {};
