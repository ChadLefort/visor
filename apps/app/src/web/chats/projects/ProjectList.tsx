import type { RemoteItem } from '@visor/shared/needs-you/priority';
import { projectGroups } from '@visor/shared/projects/project-groups';
import type { Project, Ticket } from '@visor/shared/types';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import type { ContextMenuItem } from '@visor/ui/context-menu/ContextMenu';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { reflow } from '@visor/ui/controls/disclosure-motion';
import { StatusGlyph } from '@visor/ui/feedback/ui';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ArrowDown, ArrowUp, ChevronRight, Ellipsis, Pencil, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import type { FC, HTMLAttributes } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';
import { useStore } from 'zustand';

import { ConversationList } from '~/web/conversation-list/ConversationList';
import { useDashboardPart } from '~/web/data/dashboard';
import type { ProjectSplit } from '~/web/orchestration/fold';
import { isPinned, pinMenuItem, pinnedKeys, useSetPin } from '~/web/pins/hooks';
import { layout, setProjectFolded } from '~/web/preferences/layout';
import { useSectionFold } from '~/web/preferences/useSectionFold';
import { SectionToggle } from '~/web/shared/SectionToggle';
import { linkedRowKey } from '~/web/tickets/attention';
import { LinkedRow } from '~/web/tickets/LinkedRow';

import { ChatItem } from '../ChatItem';
import { useEditProject, useStartNewChat } from '../hooks';
import { AddProject } from './AddProject';
import { useMoveKeys, useProjectDrag, useProjectOrder } from './project-order';
import type { ProjectOrder } from './project-order';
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
  shownAbove?: ReadonlySet<string>;
  splits?: ProjectSplit<RemoteItem>[];
  onSelect: (key: string) => void;
};

type ProjectRowProps = {
  project: Project;
  onNew: (path: string) => void;
  onRemove?: (project: Project) => void;
  fold?: { collapsed: boolean; controls: string; onToggle: () => void };
  working?: number;
  drag?: HTMLAttributes<HTMLElement>;
  order?: ProjectOrder;
};

type ProjectMenuProps = Pick<ProjectRowProps, 'project' | 'onNew' | 'onRemove' | 'order'>;

const moveItems = (path: string, order?: ProjectOrder): ContextMenuItem[] => {
  const up = order?.step(path, -1);
  const down = order?.step(path, 1);

  return [
    ...(up ? [{ id: 'up', label: 'Move up', icon: ArrowUp, onAction: up }] : []),
    ...(down ? [{ id: 'down', label: 'Move down', icon: ArrowDown, onAction: down }] : []),
  ];
};

const useProjectMenu = ({
  project,
  onNew,
  onRemove,
  order,
}: ProjectMenuProps): ContextMenuItem[][] => {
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
      ...moveItems(project.path, order),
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
  if (!fold) {
    return (
      <>
        <ProjectIcon project={project} />
        <span className="project-name" title={project.path}>
          {project.name}
        </span>
      </>
    );
  }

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

type WorkingBadgeProps = { count: number };

const WorkingBadge: FC<WorkingBadgeProps> = ({ count }) => {
  if (count === 0) return null;

  return (
    <span className="project-working">
      <span aria-hidden="true">
        <StatusGlyph status="running" label="" />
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

export const ProjectRow: FC<ProjectRowProps> = ({
  project,
  onNew,
  onRemove,
  fold,
  working = 0,
  drag,
  order,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div
      {...drag}
      className="project-row"
      data-list-row
      style={projectStyle(project)}
      data-colored={Boolean(project.color && project.color !== 'default') || undefined}
      data-working={working > 0 || undefined}
      data-menu-open={menuOpen || undefined}
    >
      <ProjectName project={project} fold={fold} />
      <WorkingBadge count={working} />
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
          order={order}
          onOpenChange={setMenuOpen}
        />
      )}
    </div>
  );
};

type ProjectGroupProps = Omit<ProjectRowProps, 'fold'> & {
  chats: Ticket[];
  splits: RemoteItem[];
  selected: string;
  shownAbove?: ReadonlySet<string>;
  active: boolean;
  onSelect: (key: string) => void;
};

const ProjectGroup: FC<ProjectGroupProps> = ({
  project,
  chats,
  splits,
  selected,
  shownAbove,
  active,
  onSelect,
  onNew,
  onRemove,
  working,
  order,
}) => {
  const openMenu = useContextMenu();
  const menu = useProjectMenu({ project, onNew, onRemove, order });
  const { ref, dragProps, dropProps, isDragging, landing } = useProjectDrag(project.path, order);
  const collapsed = useStore(layout, (state) => Object.hasOwn(state.foldedProjects, project.path));
  const chatsId = useId();
  const peek = !shownAbove?.has(selected);
  const shown = collapsed ? chats.filter((chat) => peek && chat.key === selected) : chats;

  const shownSplits = collapsed
    ? splits.filter((row) => peek && row.runs?.some((run) => run.instance?.key === selected))
    : splits;

  return (
    <section
      {...dropProps}
      ref={ref}
      className="project-group"
      aria-label={project.name}
      data-project={project.path}
      data-active={active || undefined}
      data-dragging={isDragging || undefined}
      data-landing={landing}
      data-context-menu
      onContextMenu={(event) => openMenu?.(event, menu)}
    >
      <ProjectRow
        project={project}
        onNew={onNew}
        onRemove={onRemove}
        working={collapsed ? working : 0}
        drag={dragProps}
        order={order}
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
            alsoAbove={selected === chat.key && Boolean(shownAbove?.has(chat.key))}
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
  <div className="ticket-heading projects-heading" data-list-heading>
    <SectionToggle
      label="Projects"
      count={projects.length}
      collapsed={collapsed}
      controls={listId}
      onToggle={onToggle}
    />
    <div className="ticket-heading-actions" data-list-actions>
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
  const pins = useDashboardPart((dashboard) => dashboard.pins).data ?? [];
  const order = useProjectOrder(projects, pins);

  // Pinned chats show in Pinned instead; removing a project still counts them.
  const pinned = pinnedKeys(pins);

  return {
    order,
    ...projectGroups(
      order.projects,
      chats.filter((chat) => chat.repository && !pinned.has(chat.key) && !excluded?.has(chat.key)),
      splits.map((split) => split.repository),
    ),
  };
};

export const ProjectList: FC<ProjectListProps> = ({
  projects,
  chats,
  selected,
  activeProject,
  excluded,
  shownAbove,
  splits = [],
  onSelect,
}) => {
  const startNew = useStartNewChat();
  const [removing, setRemoving] = useState<Project>();
  const { collapsed, listId, onToggle } = useSectionFold('projectsCollapsed');

  const { order, groups } = useProjectGroups(projects, chats, excluded, splits);
  const moveByKeys = useMoveKeys(order);

  return (
    <>
      <ProjectsHeading
        projects={projects}
        collapsed={collapsed}
        listId={listId}
        onToggle={onToggle}
      />
      <div id={listId} className="ticket-section" hidden={collapsed}>
        <nav
          className="ticket-list project-list"
          aria-label="Projects"
          onKeyDownCapture={moveByKeys}
          {...{ [VIM.list]: true }}
        >
          {groups.map(({ project, known, chats: grouped }) => (
            <ProjectGroup
              key={project.path}
              project={project}
              chats={grouped}
              splits={splits.flatMap(({ row, repository }) =>
                repository === project.path ? [row] : [],
              )}
              // Counted from every chat, since Pinned lists its own apart.
              working={
                chats.filter(
                  (chat) => chat.status === 'running' && chat.repository === project.path,
                ).length
              }
              selected={selected}
              shownAbove={shownAbove}
              active={activeProject === project.path}
              onSelect={onSelect}
              onNew={startNew}
              onRemove={known ? setRemoving : undefined}
              order={known ? order : undefined}
            />
          ))}
          {groups.length === 0 && (
            <p className="sidebar-empty">Add a repository to start chats in it.</p>
          )}
        </nav>
      </div>
      <RemoveProject project={removing} chats={chats} onClose={() => setRemoving(undefined)} />
    </>
  );
};
