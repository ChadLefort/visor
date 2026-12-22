import type { Dashboard } from '@visor/shared/home/dashboard';
import type { Project } from '@visor/shared/projects/projects';
import { sectionItems } from '@visor/shared/sections/section-items';
import { projectSection } from '@visor/shared/sections/sections';
import { foldedRuns } from '@visor/shared/workflow/run-rows';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight, Plus } from 'lucide-react';
import type { FC, ReactNode } from 'react';
import { Button, Disclosure, DisclosurePanel } from 'react-aria-components';
import { useStore } from 'zustand';

import { ConversationList } from '~/web/conversation-list/ConversationList';
import { layout, setProjectOpen } from '~/web/preferences/layout';
import { SectionItem } from '~/web/sections/SectionItem';

import { useStartNewChat } from '../hooks';
import { AddProject } from './AddProject';
import { projectStyle } from './project-style';
import { ProjectIcon } from './ProjectIcon';
import '../assets/chat.css';

const itemCount = (count: number) => (count === 1 ? '1 conversation' : `${count} conversations`);

type ProjectsHomeProps = { dashboard: Dashboard; onSelect: (key: string) => void };

type ProjectCardProps = {
  project: Project;
  dashboard: Dashboard;
  folded: ReadonlySet<string>;
  onSelect: (key: string) => void;
};

type ProjectRowProps = { project: Project; count: ReactNode; onStart: () => void };

const ProjectRow: FC<ProjectRowProps> = ({ project, count, onStart }) => (
  <div className="project-card-row">
    <ProjectIcon project={project} size={18} />
    <div>
      <strong>{project.name}</strong>
      {count}
    </div>
    <Button className="button button-quiet" onPress={onStart}>
      <Plus size={16} />
      New chat
    </Button>
  </div>
);

const ProjectCard: FC<ProjectCardProps> = ({ project, dashboard, folded, onSelect }) => {
  const startNew = useStartNewChat();
  const open = useStore(layout, (state) => Object.hasOwn(state.openProjects, project.path));
  const colored = Boolean(project.color && project.color !== 'default') || undefined;
  const items = sectionItems(dashboard, projectSection(project.path), folded);

  if (!items.length) {
    return (
      <li className="project-card" style={projectStyle(project)} data-colored={colored}>
        <ProjectRow
          project={project}
          count={<span>{itemCount(0)}</span>}
          onStart={() => startNew(project.path)}
        />
      </li>
    );
  }

  return (
    <li className="project-card" style={projectStyle(project)} data-colored={colored}>
      <Disclosure
        isExpanded={open}
        onExpandedChange={(next) => setProjectOpen(project.path, next)}
        style={{ display: 'contents' }}
      >
        <ProjectRow
          project={project}
          count={
            <Button slot="trigger" className="project-card-toggle">
              <ChevronRight size={14} aria-hidden="true" />
              {itemCount(items.length)}
            </Button>
          }
          onStart={() => startNew(project.path)}
        />
        <DisclosurePanel>
          <ConversationList
            className="project-card-chats"
            aria-label={`${project.name} chats and tickets`}
            selected=""
          >
            {items.map((item) => (
              <SectionItem key={item.key} item={item} selected="" onSelect={onSelect} />
            ))}
          </ConversationList>
        </DisclosurePanel>
      </Disclosure>
    </li>
  );
};

export const ProjectsHome: FC<ProjectsHomeProps> = ({ dashboard, onSelect }) => {
  const projects = dashboard.projects ?? [];
  const folded = foldedRuns(dashboard);

  return (
    <section className="projects-home" aria-labelledby="projects-title">
      <div className="projects-home-intro">
        <h1 id="projects-title">Projects</h1>
        <p>
          Add a repository once, then start chats in it. Each chat edits in the directory or its own
          worktree.
        </p>
      </div>
      <ul className="project-cards" {...{ [VIM.list]: 'controls' }}>
        {projects.map((project) => (
          <ProjectCard
            key={project.path}
            project={project}
            dashboard={dashboard}
            folded={folded}
            onSelect={onSelect}
          />
        ))}
      </ul>
      <AddProject projects={projects} label="Add a project" className="button button-quiet" />
    </section>
  );
};
