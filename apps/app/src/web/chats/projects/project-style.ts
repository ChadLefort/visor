import type { Project } from '@visor/shared/types';
import type { CSSProperties } from 'react';

export const projectStyle = (project: Project): CSSProperties & { '--project-color': string } => ({
  '--project-color': `var(--${project.color === 'default' || !project.color ? 'muted' : project.color})`,
});
