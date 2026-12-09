import type { Project } from '@visor/shared/projects/projects';
import { FolderGit2 } from 'lucide-react';
import type { FC } from 'react';

import { ProjectIcon } from '~/web/chats/projects/ProjectIcon';

type IconProps = { project?: Project; size?: number };

export const TodoProjectIcon: FC<IconProps> = ({ project, size = 14 }) =>
  project ? (
    <ProjectIcon project={project} size={size} />
  ) : (
    <FolderGit2 className="todo-project-none" size={size} aria-hidden="true" />
  );
