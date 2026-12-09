import type { Project } from '@visor/shared/projects/projects';
import { BookOpen, Code2, FolderGit2, Globe, Terminal } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';

import { conversations } from '~/web/data/conversations';

import { projectStyle } from './project-style';
import '../assets/project.css';

const ICONS = { folder: FolderGit2, code: Code2, globe: Globe, terminal: Terminal, book: BookOpen };

type AutoProjectIconProps = { path: string; version: string; size: number };

const AutoProjectIcon: FC<AutoProjectIconProps> = ({ path, version, size }) => {
  const [failed, setFailed] = useState(false);

  if (failed) return <FolderGit2 size={size} aria-hidden="true" />;

  return (
    <img
      src={`/api${conversations.projects.icon.$path({ query: { project: path, v: version } })}`}
      width={size}
      height={size}
      alt=""
      onError={() => setFailed(true)}
    />
  );
};

type ProjectIconProps = { project: Project; size?: number };

export const ProjectIcon: FC<ProjectIconProps> = ({ project, size = 16 }) => {
  const icon = project.icon ?? 'auto';
  const Icon = icon === 'auto' ? FolderGit2 : ICONS[icon];

  return (
    <span className="project-icon" style={projectStyle(project)} aria-hidden="true">
      {icon === 'auto' && project.iconVersion ? (
        <AutoProjectIcon
          key={`${project.path}:${project.iconVersion}`}
          path={project.path}
          version={project.iconVersion}
          size={size}
        />
      ) : (
        <Icon size={size} />
      )}
    </span>
  );
};
