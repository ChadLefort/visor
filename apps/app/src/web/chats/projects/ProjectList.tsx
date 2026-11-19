import type { Project, Ticket } from '@visor/shared/types';
import { type ContextMenuItem, useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import { Button, Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { reflow } from '@visor/ui/disclosure-motion';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { StatusIcon } from '@visor/ui/ui';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight, Ellipsis, Pencil, Plus, Trash2 } from 'lucide-react';
import { type FC, useId, useState } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';
import { useStore } from 'zustand';

import { ConversationList } from '@/web/conversation-list/ConversationList';
import { useDashboardPart } from '@/web/data/dashboard';
import type { ProjectSplit } from '@/web/orchestration/fold';
import { isPinned, pinMenuItem, pinnedKeys, useSetPin } from '@/web/pins/hooks';
import { layout, setProjectFolded } from '@/web/preferences/layout';
import { useSectionFold } from '@/web/preferences/useSectionFold';
import { repositoryName } from '@/web/repositories/RepositoryPicker';
import { SectionToggle } from '@/web/shared/SectionToggle';
import { linkedRowKey } from '@/web/tickets/attention';
import type { RemoteItem } from '@/web/tickets/linked-items';
import { LinkedRow } from '@/web/tickets/LinkedRow';

import { ChatItem } from '../ChatItem';
import { useEditProject, useStartNewChat } from '../hooks';
import { AddProject } from './AddProject';
import { projectStyle } from './project-style';
import { ProjectIcon } from './ProjectIcon';
import { RemoveProject } from './RemoveProject';
import '../assets/chat.css';

type ProjectListProps = {
  projects: Project[];
  chats: Ticket[];
  selected: string;
  activeProject?: string;
  excluded?: ReadonlySet<string>;
  /** Orchestrators from other instances, each shown in the project its runs here work in. */
  splits?: ProjectSplit<RemoteItem>[];
  onSelect: (key: string) => void;
};

type ProjectRowProps = {
  project: Project;
  onNew: (path: string) => void;
  /** Left out for a folder that isn't a project: it has no pin or remove, only its chats. */
  onRemove?: (project: Project) => void;
  fold?: { collapsed: boolean; controls: string; onToggle: () => void };
  /** Its chats that are running, which the banner counts while it's folded and they're out of sight. */
  working?: Ticket[];
};

type ProjectMenuProps = Pick<ProjectRowProps, 'project' | 'onNew' | 'onRemove'>;

// What a project offers, from its ⋯ button and on right-click. A folder that isn't a project
// only starts chats.
const useProjectMenu = ({ project, onNew, onRemove }: ProjectMenuProps): ContextMenuItem[][] => {
  const setPin = useSetPin();
  const edit = useEditProject();
  const pin = { kind: 'project', path: project.path } as const;
  const pinned = useDashboardPart((dashboard) => isPinned(dashboard, pin)).data ?? false;
  const newChat = { id: 'new', label: 'New chat', icon: Plus, onAction: () => onNew(project.path) };

  if (!onRemove) return [[newChat]];

  return [
    [
      newChat,
      { id: 'edit', label: 'Edit project', icon: Pencil, onAction: () => edit(project.path) },
      pinMenuItem(pinned, pin, setPin.mutate),
    ],
    [
      {
        id: 'remove',
        label: 'Remove project',
        icon: Trash2,
        tone: 'danger',
        onAction: () => onRemove(project),
      },
    ],
  ];
};

const ProjectName: FC<Pick<ProjectRowProps, 'project' | 'fold'>> = ({ project, fold }) => {
  if (!fold)
    return (
      <>
        <ProjectIcon project={project} />
        <span className="project-name" title={project.path}>
          {project.name}
        </span>
      </>
    );

  return (
    <Button
      className="project-toggle ticket-heading-toggle"
      aria-expanded={!fold.collapsed}
      aria-controls={fold.controls}
      onPress={fold.onToggle}
      {...{ [VIM.item]: true }}
    >
      <ChevronRight size={14} className="ticket-heading-chevron" aria-hidden="true" />
      <ProjectIcon project={project} />
      <span className="project-name" title={project.path}>
        {project.name}
      </span>
    </Button>
  );
};

type ProjectActionsProps = ProjectMenuProps & { onOpenChange: (open: boolean) => void };

const ProjectActions: FC<ProjectActionsProps> = ({ onOpenChange, ...props }) => {
  const { project } = props;
  const items = useProjectMenu(props).flat();

  return (
    <MenuTrigger onOpenChange={onOpenChange}>
      <Button
        className="sidebar-toggle project-new"
        aria-label={`More actions for ${project.name}`}
      >
        <Ellipsis size={16} />
      </Button>
      <ResponsivePopover
        title={`${project.name} actions`}
        className="run-actions-popover"
        placement="bottom end"
      >
        <Menu className="run-actions-menu" aria-label={`${project.name} actions`}>
          {items.map(({ id, label, icon: Icon, onAction }) => (
            <MenuItem key={id} id={id} textValue={label} onAction={onAction}>
              {Icon && <Icon size={16} aria-hidden="true" />}
              <Text slot="label">{label}</Text>
            </MenuItem>
          ))}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};

type WorkingBadgeProps = { working: Ticket[] };

// How many of its chats are running, with the mark the first of them shows in its row. A narrow
// banner shows only the number; screen readers always hear the whole count.
const WorkingBadge: FC<WorkingBadgeProps> = ({ working: [first, ...rest] }) => {
  if (!first) return null;

  const count = rest.length + 1;

  return (
    <span className="project-working">
      <span aria-hidden="true">
        <StatusIcon status="running" label="" pet={{ key: first.key, provider: first.provider }} />
      </span>
      <span aria-hidden="true">
        {count}
        <span className="project-working-word"> working</span>
      </span>
      <span className="sr-only">
        {count} {count === 1 ? 'chat' : 'chats'} working
      </span>
    </span>
  );
};

/**
 * A project's banner. While its chats run, a count of them takes the place of its buttons, which
 * come back on hover, on focus within it, and while its menu is open.
 */
export const ProjectRow: FC<ProjectRowProps> = ({
  project,
  onNew,
  onRemove,
  fold,
  working = [],
}) => {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div
      className="project-row"
      style={projectStyle(project)}
      data-colored={Boolean(project.color && project.color !== 'default') || undefined}
      data-working={working.length > 0 || undefined}
      data-menu-open={menuOpen || undefined}
    >
      <ProjectName project={project} fold={fold} />
      <WorkingBadge working={working} />
      <TooltipTrigger>
        <Button
          className="sidebar-toggle project-new"
          aria-label={`New chat in ${project.name}`}
          onPress={() => onNew(project.path)}
        >
          <Plus size={16} />
        </Button>
        <Tooltip placement="bottom">New chat in {project.name}</Tooltip>
      </TooltipTrigger>
      {onRemove && (
        <ProjectActions
          project={project}
          onNew={onNew}
          onRemove={onRemove}
          onOpenChange={setMenuOpen}
        />
      )}
    </div>
  );
};

type ProjectGroupProps = Omit<ProjectRowProps, 'fold'> & {
  chats: Ticket[];
  /** Orchestrators on other instances with runs here in this project, each with its runs under it. */
  splits: RemoteItem[];
  selected: string;
  active: boolean;
  onSelect: (key: string) => void;
};

const ProjectGroup: FC<ProjectGroupProps> = ({
  project,
  chats,
  splits,
  selected,
  active,
  onSelect,
  onNew,
  onRemove,
  working,
}) => {
  const openMenu = useContextMenu();
  const menu = useProjectMenu({ project, onNew, onRemove });
  const collapsed = useStore(layout, (state) => state.foldedProjects[project.path] === true);
  const chatsId = useId();
  const shown = collapsed ? chats.filter((chat) => chat.key === selected) : chats;

  // A folded project still shows a split whose run here is open, as it does for a chat.
  const shownSplits = collapsed
    ? splits.filter((row) => row.runs?.some((run) => run.instance?.key === selected))
    : splits;

  return (
    <section
      className="project-group"
      aria-label={project.name}
      data-active={active || undefined}
      data-context-menu
      onContextMenu={(event) => openMenu?.(event, menu)}
    >
      <ProjectRow
        project={project}
        onNew={onNew}
        onRemove={onRemove}
        working={collapsed ? working : []}
        fold={{
          collapsed,
          controls: chatsId,
          onToggle: () =>
            reflow(document.getElementById(chatsId), () =>
              setProjectFolded(project.path, !collapsed),
            ),
        }}
      />
      <ConversationList
        id={chatsId}
        className="project-chats"
        aria-label={`${project.name} chats`}
        selected={selected}
        unselectable={shownSplits.map(linkedRowKey)}
      >
        {shownSplits.map((row) => (
          <LinkedRow key={linkedRowKey(row)} item={row} onSelect={onSelect} />
        ))}
        {shown.map((chat) => (
          <ChatItem
            key={chat.key}
            chat={chat}
            selected={selected === chat.key}
            onSelect={onSelect}
          />
        ))}
      </ConversationList>
    </section>
  );
};

type ProjectsHeadingProps = {
  projects: Project[];
  collapsed: boolean;
  listId: string;
  onToggle: () => void;
};

const ProjectsHeading: FC<ProjectsHeadingProps> = ({ projects, collapsed, listId, onToggle }) => (
  <div className="ticket-heading projects-heading">
    <SectionToggle
      label="Projects"
      count={projects.length}
      collapsed={collapsed}
      controls={listId}
      onToggle={onToggle}
    />
    <div className="ticket-heading-actions">
      <AddProject projects={projects} />
    </div>
  </div>
);

const useProjectGroups = (
  projects: Project[],
  chats: Ticket[],
  excluded?: ReadonlySet<string>,
  splits: ProjectSplit<RemoteItem>[] = [],
) => {
  // Pinned projects come first, in the order they were pinned; the rest keep theirs.
  const pins = useDashboardPart((dashboard) => dashboard.pins).data ?? [];

  const pinnedOrder = (project: Project) => {
    const index = pins.findIndex((pin) => pin.kind === 'project' && pin.path === project.path);

    return index === -1 ? pins.length : index;
  };

  // Pinned chats show in Pinned instead; removing a project still counts them.
  const pinned = pinnedKeys(pins);

  const listed = chats.filter(
    (chat) => chat.repository && !pinned.has(chat.key) && !excluded?.has(chat.key),
  );

  const known = new Set(projects.map((project) => project.path));

  // A Jira ticket continued as a chat, or a chat a ticket's agent started, works in a repository
  // that may not be a project. It shows under its folder's name rather than nowhere.
  const folders = [
    ...new Set(
      [
        ...listed.flatMap((chat) => chat.repository ?? []),
        ...splits.map((split) => split.repository),
      ].filter((path) => !known.has(path)),
    ),
  ].map((path) => ({ path, name: repositoryName(path) }));

  const ordered = [...projects.toSorted((a, b) => pinnedOrder(a) - pinnedOrder(b)), ...folders];

  return { listed, ordered, known };
};

export const ProjectList: FC<ProjectListProps> = ({
  projects,
  chats,
  selected,
  activeProject,
  excluded,
  splits = [],
  onSelect,
}) => {
  const startNew = useStartNewChat();
  const [removing, setRemoving] = useState<Project>();
  const { collapsed, listId, onToggle } = useSectionFold('projectsCollapsed');

  const { listed, ordered, known } = useProjectGroups(projects, chats, excluded, splits);

  return (
    <>
      <ProjectsHeading
        projects={projects}
        collapsed={collapsed}
        listId={listId}
        onToggle={onToggle}
      />
      <div id={listId} className="ticket-section" hidden={collapsed}>
        <nav className="ticket-list project-list" aria-label="Projects" {...{ [VIM.list]: true }}>
          {ordered.map((project) => (
            <ProjectGroup
              key={project.path}
              project={project}
              chats={listed.filter((chat) => chat.repository === project.path)}
              splits={splits.flatMap(({ row, repository }) =>
                repository === project.path ? [row] : [],
              )}
              // Counted from every chat, since Pinned lists its own apart.
              working={chats.filter(
                (chat) => chat.status === 'running' && chat.repository === project.path,
              )}
              selected={selected}
              active={activeProject === project.path}
              onSelect={onSelect}
              onNew={startNew}
              onRemove={known.has(project.path) ? setRemoving : undefined}
            />
          ))}
          {ordered.length === 0 && (
            <p className="sidebar-empty">Add a repository to start chats in it.</p>
          )}
        </nav>
      </div>
      <RemoveProject project={removing} chats={chats} onClose={() => setRemoving(undefined)} />
    </>
  );
};
