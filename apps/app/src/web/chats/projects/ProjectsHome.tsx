import type { Project, Ticket } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { Bone, range, skeleton, wave } from '@visor/ui/Skeleton';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight, Plus } from 'lucide-react';
import { type FC, useId } from 'react';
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

const ProjectCardSkeleton: FC<{ index: number }> = ({ index }) => (
  <li className="project-card" style={wave(index)}>
    <div className="project-card-row">
      <Bone width={18} height={18} className="bone-icon" />
      <div>
        <strong>
          <Bone width={index ? 110 : 150} />
        </strong>
        <Bone width={60} />
      </div>
      <Bone width={112} height={40} className="bone-box" />
    </div>
  </li>
);

type ProjectCardProps = { project: Project; chats: Ticket[]; onSelect: (key: string) => void };

/** A project, its chats open under it once asked for, and remembered that way on this device. */
const ProjectCard: FC<ProjectCardProps> = ({ project, chats, onSelect }) => {
  const startNew = useStartNewChat();
  const open = useStore(layout, (state) => state.openProjects[project.path] === true);
  const chatsId = useId();

  return (
    <li
      className="project-card"
      style={projectStyle(project)}
      data-colored={Boolean(project.color && project.color !== 'default') || undefined}
    >
      <div className="project-card-row">
        <ProjectIcon project={project} size={18} />
        <div>
          <strong>{project.name}</strong>
          {chats.length ? (
            <Button
              className="project-card-toggle"
              aria-expanded={open}
              aria-controls={chatsId}
              onPress={() => setProjectOpen(project.path, !open)}
            >
              <ChevronRight size={14} aria-hidden="true" />
              {chatCount(chats.length)}
            </Button>
          ) : (
            <span>{chatCount(0)}</span>
          )}
        </div>
        <Button className="button button-quiet" onPress={() => startNew(project.path)}>
          <Plus size={16} />
          New chat
        </Button>
      </div>
      {open && chats.length > 0 && (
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
    </li>
  );
};

// The Projects view before a project or chat is chosen.
export const ProjectsHome: FC<ProjectsHomeProps> = ({ projects, chats, onSelect }) => (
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
      {!projects && range(2).map((index) => <ProjectCardSkeleton key={index} index={index} />)}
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
