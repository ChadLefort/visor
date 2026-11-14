import type { Project } from '@visor/shared/types';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { Check, ChevronDown } from 'lucide-react';
import type { FC } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';

import { ProjectIcon } from './ProjectIcon';

type ProjectSwitcherProps = {
  project: Project;
  projects: Project[];
  onSwitch: (path: string) => void;
};

const ProjectMenu: FC<ProjectSwitcherProps> = ({ project, projects, onSwitch }) => (
  <Menu
    className="run-actions-menu project-menu"
    aria-label="Projects"
    onAction={(path) => onSwitch(String(path))}
  >
    {projects.map((item) => (
      <MenuItem key={item.path} id={item.path} textValue={item.name}>
        <ProjectIcon project={item} />
        <Text slot="label">{item.name}</Text>
        {item.path === project.path && <Check size={16} aria-hidden="true" />}
      </MenuItem>
    ))}
  </Menu>
);

/** The top bar's project, which opens another project's new chat. */
export const ProjectSwitcher: FC<ProjectSwitcherProps> = ({ project, projects, onSwitch }) => {
  const name = (
    <>
      <ProjectIcon project={project} />
      <strong>{project.name}</strong>
    </>
  );

  if (projects.length < 2) return name;

  return (
    <MenuTrigger>
      <Button className="topbar-project" aria-label={`Switch project, now ${project.name}`}>
        {name}
        <ChevronDown size={14} aria-hidden="true" />
      </Button>
      <ResponsivePopover title="Projects" className="run-actions-popover" placement="bottom start">
        <ProjectMenu project={project} projects={projects} onSwitch={onSwitch} />
      </ResponsivePopover>
    </MenuTrigger>
  );
};
