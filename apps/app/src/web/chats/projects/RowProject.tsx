import type { Project } from '@visor/shared/projects/projects';
import type { FC } from 'react';

import { ProjectIcon } from './ProjectIcon';

export const RowProject: FC<{ project?: Project }> = ({ project }) =>
  project && (
    <span className="row-project" role="img" aria-label={project.name} title={project.name}>
      <ProjectIcon project={project} size={14} />
    </span>
  );
