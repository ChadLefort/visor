import type { Project } from '@visor/shared/types';

import { projectStyle } from '~/web/chats/projects/project-style';

/** What tints a chip with its project's colour, as the chat list tints a coloured project's rows. */
export const projectTint = (project?: Project) =>
  project?.color && project.color !== 'default'
    ? { 'data-colored': true, style: projectStyle(project) }
    : {};
