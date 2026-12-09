import { projectTone } from '@visor/shared/projects/project-groups';
import type { Project } from '@visor/shared/projects/projects';
import type { CSSProperties } from 'react';

export const projectStyle = (project: Project): CSSProperties & { '--project-color': string } => ({
  '--project-color': `var(--${projectTone(project.color)})`,
});
