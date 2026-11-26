import type { Project, Ticket } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { toggleSection } from '@visor/ui/disclosure-motion';
import { Bone, range, skeleton, wave } from '@visor/ui/Skeleton';
import { hasFields, persistedStore } from '@visor/ui/state/persisted';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight, Plus } from 'lucide-react';
import { type FC, type ReactNode, useEffect, useId } from 'react';
import { Disclosure, DisclosurePanel } from 'react-aria-components';
import { useStore } from 'zustand';

import { ConversationList } from '@/web/conversation-list/ConversationList';
import { layout, setProjectOpen } from '@/web/preferences/layout';

import { ChatItem } from '../ChatItem';
import { useStartNewChat } from '../hooks';
import { AddProject } from './AddProject';
import { projectStyle } from './project-style';
import { ProjectIcon } from './ProjectIcon';
import '../assets/chat.css';

const chatCount = (count: number) => (count === 1 ? '1 chat' : `${count} chats`);

type ProjectsHomeProps = {
  /** Left out until the dashboard loads, when the cards are bones. */
  projects?: Project[];
  chats: Ticket[];
  onSelect: (key: string) => void;
};

// How many projects the page last listed on this device, so its bones are as many as its cards.
const shownCount = persistedStore<{ count: number }>({
  key: 'visor:projects:count',
  defaults: { count: 1 },
  accept: (value): value is { count: number } =>
    hasFields<{ count: number }>(value, {
      count: (field) => Number.isInteger(field) && Number(field) >= 0,
    }),
});

// Past these, the bones already run off the screen.
const MOST_BONES = 12;

const useRememberedCount = (projects?: Project[]) => {
  const count = useStore(shownCount, (state) => state.count);
  const listed = projects?.length;

  // The store lives outside React, so the count it keeps follows the list as it loads.
  useEffect(() => {
    if (listed !== undefined && listed !== shownCount.getState().count)
      shownCount.setState({ count: listed });
  }, [listed]);

  return Math.min(count, MOST_BONES);
};

// A card with chats, the usual kind: its name over a chat count that opens them, and New chat.
const ProjectCardSkeleton: FC<{ index: number }> = ({ index }) => (
  <li className="project-card" style={wave(index)}>
    <div className="project-card-row">
      <Bone width={18} height={18} className="bone-icon" />
      <div>
        <strong>
          <Bone width={index % 2 ? 110 : 150} />
        </strong>
        <span className="project-card-toggle">
          <Bone width={60} />
        </span>
      </div>
      <span className="button button-quiet">
        <Bone width={16} height={16} className="bone-icon" />
        <Bone width="4.5em" />
      </span>
    </div>
  </li>
);

type ProjectCardProps = { project: Project; chats: Ticket[]; onSelect: (key: string) => void };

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

/** A project, its chats open under it once asked for, and remembered that way on this device. */
const ProjectCard: FC<ProjectCardProps> = ({ project, chats, onSelect }) => {
  const startNew = useStartNewChat();
  const open = useStore(layout, (state) => state.openProjects[project.path] === true);
  const chatsId = useId();
  const colored = Boolean(project.color && project.color !== 'default') || undefined;

  if (!chats.length)
    return (
      <li className="project-card" style={projectStyle(project)} data-colored={colored}>
        <ProjectRow
          project={project}
          count={<span>{chatCount(0)}</span>}
          onStart={() => startNew(project.path)}
        />
      </li>
    );

  return (
    <li className="project-card" style={projectStyle(project)} data-colored={colored}>
      <Disclosure
        isExpanded={open}
        onExpandedChange={() =>
          toggleSection(
            () => document.getElementById(chatsId),
            open,
            (next) => setProjectOpen(project.path, next),
          )
        }
        style={{ display: 'contents' }}
      >
        <ProjectRow
          project={project}
          count={
            <Button slot="trigger" className="project-card-toggle">
              <ChevronRight size={14} aria-hidden="true" />
              {chatCount(chats.length)}
            </Button>
          }
          onStart={() => startNew(project.path)}
        />
        <DisclosurePanel>
          {open && (
            <ConversationList
              id={chatsId}
              className="project-card-chats"
              aria-label={`${project.name} chats`}
              selected=""
            >
              {chats.map((chat) => (
                <ChatItem key={chat.key} chat={chat} selected={false} onSelect={onSelect} />
              ))}
            </ConversationList>
          )}
        </DisclosurePanel>
      </Disclosure>
    </li>
  );
};

// The Projects view before a project or chat is chosen.
export const ProjectsHome: FC<ProjectsHomeProps> = ({ projects, chats, onSelect }) => {
  const bones = useRememberedCount(projects);

  return (
    <section className="projects-home" aria-labelledby="projects-title">
      <div className="projects-home-intro">
        <h1 id="projects-title">Projects</h1>
        <p>
          Add a repository once, then start chats in it. Each chat edits in the folder or its own
          worktree.
        </p>
      </div>
      <ul
        className="project-cards"
        {...(projects ? { [VIM.list]: 'controls' } : skeleton('Loading projects'))}
      >
        {!projects &&
          range(bones).map((index) => <ProjectCardSkeleton key={index} index={index} />)}
        {projects?.map((project) => (
          <ProjectCard
            key={project.path}
            project={project}
            chats={chats.filter((chat) => chat.repository === project.path)}
            onSelect={onSelect}
          />
        ))}
      </ul>
      <AddProject projects={projects ?? []} label="Add a project" className="button button-quiet" />
    </section>
  );
};
