import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { isPinned } from '@visor/shared/home/pins';
import type { RemoteItem } from '@visor/shared/needs-you/priority';
import { repositoryName } from '@visor/shared/projects/project-groups';
import type { Project } from '@visor/shared/projects/projects';
import { projectSection, sectionProject } from '@visor/shared/sections/sections';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import type { ContextMenuItem } from '@visor/ui/context-menu/ContextMenu';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { reflow } from '@visor/ui/controls/disclosure-motion';
import { StatusGlyph } from '@visor/ui/feedback/ui';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight, Ellipsis, Pencil, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import type { FC, HTMLAttributes, KeyboardEvent } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';
import { useStore } from 'zustand';

import { ConversationList } from '~/web/conversation-list/ConversationList';
import { useDashboardPart } from '~/web/data/dashboard';
import type { ProjectSplit } from '~/web/orchestration/fold';
import { moveMenuItems, useMoveKeys, useOrderDrag } from '~/web/order/order-drag';
import type { Step } from '~/web/order/order-drag';
import { pinMenuItem, useSetPin } from '~/web/pins/hooks';
import { layout, setProjectFolded } from '~/web/preferences/layout';
import { useSectionFold } from '~/web/preferences/useSectionFold';
import { SectionItem } from '~/web/sections/SectionItem';
import { sectionItems } from '~/web/sections/sections';
import { SectionToggle } from '~/web/shared/SectionToggle';
import { linkedRowKey } from '~/web/tickets/attention';
import { LinkedRow } from '~/web/tickets/LinkedRow';

import { useEditProject, useStartNewChat } from '../hooks';
import { AddProject } from './AddProject';
import { PROJECT_TYPE, useProjectOrder } from './project-order';
import type { ProjectOrder } from './project-order';
import { projectStyle } from './project-style';
import { ProjectIcon } from './ProjectIcon';
import { RemoveProject } from './RemoveProject';
import '../assets/chat.css';

type ProjectListProps = {
  dashboard: Dashboard;
  selected: string;
  activeProject?: string;
  excluded?: ReadonlySet<string>;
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
  move?: Step;
};

type ProjectMenuProps = Pick<ProjectRowProps, 'project' | 'onNew' | 'onRemove' | 'move'>;

const useProjectMenu = ({
  project,
  onNew,
  onRemove,
  move,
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
      ...moveMenuItems(move),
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
  move,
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
          move={move}
          onOpenChange={setMenuOpen}
        />
      )}
    </div>
  );
};

type ProjectGroupProps = Omit<ProjectRowProps, 'fold' | 'move'> & {
  order?: ProjectOrder;
  items: Ticket[];
  splits: RemoteItem[];
  selected: string;
  active: boolean;
  onSelect: (key: string) => void;
};

const ProjectGroup: FC<ProjectGroupProps> = ({
  project,
  items,
  splits,
  selected,
  active,
  onSelect,
  onNew,
  onRemove,
  working,
  order,
}) => {
  const openMenu = useContextMenu();
  const move: Step | undefined = order && ((by) => order.step(project.path, by));
  const menu = useProjectMenu({ project, onNew, onRemove, move });

  const { ref, dragProps, dropProps, isDragging, landing } = useOrderDrag(
    PROJECT_TYPE,
    project.path,
    order,
  );

  const collapsed = useStore(layout, (state) => Object.hasOwn(state.foldedProjects, project.path));
  const chatsId = useId();
  const shown = collapsed ? items.filter((item) => item.key === selected) : items;

  const shownSplits = collapsed
    ? splits.filter((row) => row.runs?.some((run) => run.instance?.key === selected))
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
        move={move}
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
        aria-label={`${project.name} chats and tickets`}
        selected={selected}
        unselectable={shownSplits.map(linkedRowKey)}
      >
        {shownSplits.map((row) => (
          <LinkedRow key={linkedRowKey(row)} item={row} onSelect={onSelect} />
        ))}
        {shown.map((item) => (
          <SectionItem key={item.key} item={item} selected={selected} onSelect={onSelect} />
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
  dashboard: Dashboard,
  excluded: ReadonlySet<string> | undefined,
  splits: ProjectSplit<RemoteItem>[],
) => {
  const order = useProjectOrder(dashboard.projects ?? [], dashboard.pins ?? []);
  const known = new Set(order.projects.map(({ path }) => path));

  const others = (dashboard.sections ?? []).flatMap(({ id }) => {
    const path = sectionProject(id);

    return path && !known.has(path) ? [{ path, name: repositoryName(path) }] : [];
  });

  const groups = [...order.projects, ...others].map((project) => {
    const id = projectSection(project.path);

    return {
      project,
      known: known.has(project.path),
      items: sectionItems(dashboard, id, excluded),
      working: sectionItems(dashboard, id).filter((item) => item.status === 'running').length,
      splits: splits.flatMap(({ row, repository }) => (repository === project.path ? [row] : [])),
    };
  });

  return {
    order,
    groups: groups.filter((group) => group.known || group.items.length || group.splits.length),
  };
};

const useProjectKeys = (order: ProjectOrder) => {
  const moveKeys = useMoveKeys(order.projects.map(({ path }) => path).join('\n'));

  return (event: KeyboardEvent<HTMLElement>) => {
    const header =
      event.target instanceof HTMLElement ? event.target.closest('.project-row') : null;

    const path = header?.closest('[data-project]')?.getAttribute('data-project');

    if (path) moveKeys(event, (by) => order.step(path, by));
  };
};

export const ProjectList: FC<ProjectListProps> = ({
  dashboard,
  selected,
  activeProject,
  excluded,
  splits = [],
  onSelect,
}) => {
  const startNew = useStartNewChat();
  const [removing, setRemoving] = useState<Project>();
  const { collapsed, listId, onToggle } = useSectionFold('projectsCollapsed');

  const { order, groups } = useProjectGroups(dashboard, excluded, splits);
  const moveByKeys = useProjectKeys(order);

  return (
    <>
      <ProjectsHeading
        projects={dashboard.projects ?? []}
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
          {groups.map(({ project, known, items, working, splits: shownSplits }) => (
            <ProjectGroup
              key={project.path}
              project={project}
              items={items}
              splits={shownSplits}
              working={working}
              selected={selected}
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
      <RemoveProject project={removing} onClose={() => setRemoving(undefined)} />
    </>
  );
};
