import { waitsOnOwner } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { isPinned } from '@visor/shared/home/pins';
import { linkedRowKey } from '@visor/shared/needs-you/listed-needs';
import type { RemoteItem } from '@visor/shared/needs-you/priority';
import { listedProjects } from '@visor/shared/projects/listed-projects';
import type { Project } from '@visor/shared/projects/projects';
import { sectionItems } from '@visor/shared/sections/section-items';
import { projectSection } from '@visor/shared/sections/sections';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import type { ContextMenuItem } from '@visor/ui/context-menu/ContextMenu';
import { Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { reflow } from '@visor/ui/controls/disclosure-motion';
import { StatusGlyph } from '@visor/ui/feedback/ui';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import type { FC, HTMLAttributes, KeyboardEvent } from 'react';
import { Button } from 'react-aria-components';
import { useStore } from 'zustand';

import { ConversationList } from '~/web/conversation-list/ConversationList';
import { useDashboardPart } from '~/web/data/dashboard';
import type { ProjectSplit } from '~/web/orchestration/fold';
import { moveMenuItems, useMoveKeys, useOrderDrag } from '~/web/order/order-drag';
import type { Step } from '~/web/order/order-drag';
import { peeks } from '~/web/peek/subject';
import { pinMenuItem, useSetPin } from '~/web/pins/hooks';
import { layout, setProjectFolded } from '~/web/preferences/layout';
import { useSectionFold } from '~/web/preferences/useSectionFold';
import { SectionItem } from '~/web/sections/SectionItem';
import { MoreMenu } from '~/web/shared/MoreMenu';
import { SectionToggle } from '~/web/shared/SectionToggle';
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
  tally?: Tally;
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
  const name = (
    <>
      <ProjectIcon project={project} />
      <span className="project-name" title={project.path}>
        {project.name}
      </span>
    </>
  );

  if (!fold) return name;

  return (
    <Button
      className="project-toggle ticket-heading-toggle"
      aria-expanded={!fold.collapsed}
      aria-controls={fold.controls}
      onPress={fold.onToggle}
      {...{ [VIM.item]: true }}
    >
      {name}
      <ChevronRight size={14} className="ticket-heading-chevron" aria-hidden="true" />
    </Button>
  );
};

const ProjectActions: FC<ProjectMenuProps> = (props) => {
  const { name } = props.project;
  const sections = useProjectMenu(props);

  return (
    <MoreMenu
      label={`More actions for ${name}`}
      title={`${name} actions`}
      sections={sections}
      className="sidebar-toggle project-new"
    />
  );
};

type Tally = Record<'waiting' | 'working' | 'finished', number>;

const tallyOf = (items: readonly Ticket[]): Tally => ({
  waiting: items.filter((item) => waitsOnOwner(item) && !item.unseenCompletion).length,
  working: items.filter(({ status }) => status === 'running').length,
  finished: items.filter(({ unseenCompletion }) => unseenCompletion).length,
});

const TALLIES = [
  { kind: 'waiting', status: 'waiting', words: 'waiting on you' },
  { kind: 'working', status: 'running', words: 'working' },
  { kind: 'finished', status: 'completed', words: 'finished' },
] as const;

const TallyBadges: FC<{ tally: Tally }> = ({ tally }) =>
  TALLIES.filter(({ kind }) => tally[kind] > 0).map(({ kind, status, words }) => (
    <span
      key={kind}
      className="project-tally mono"
      role="img"
      aria-label={`${tally[kind]} ${words}`}
      title={`${tally[kind]} ${words}`}
    >
      <StatusGlyph status={status} label="" />
      {tally[kind]}
    </span>
  ));

export const ProjectRow: FC<ProjectRowProps> = ({
  project,
  onNew,
  onRemove,
  fold,
  tally,
  drag,
  move,
}) => {
  return (
    <div
      {...drag}
      className="project-row"
      data-list-row
      {...(fold?.collapsed && peeks('project', project.path))}
      style={projectStyle(project)}
      data-colored={Boolean(project.color && project.color !== 'default') || undefined}
    >
      <ProjectName project={project} fold={fold} />
      {tally && <TallyBadges tally={tally} />}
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
        <ProjectActions project={project} onNew={onNew} onRemove={onRemove} move={move} />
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
  tally,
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
        tally={collapsed ? tally : undefined}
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

type ProjectsHeadingProps = ReturnType<typeof useSectionFold> & { projects: Project[] };

const ProjectsHeading: FC<ProjectsHeadingProps> = ({ projects, ...fold }) => (
  <div className="ticket-heading projects-heading" data-list-heading>
    <SectionToggle label="Projects" count={projects.length} {...fold} />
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

  const groups = listedProjects(order.projects, dashboard.sections).map(({ project, known }) => {
    const id = projectSection(project.path);

    return {
      project,
      known,
      items: sectionItems(dashboard, id, excluded),
      tally: tallyOf(sectionItems(dashboard, id)),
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
  const fold = useSectionFold('projectsCollapsed');

  const { order, groups } = useProjectGroups(dashboard, excluded, splits);
  const moveByKeys = useProjectKeys(order);

  return (
    <>
      <ProjectsHeading projects={dashboard.projects ?? []} {...fold} />
      <div id={fold.listId} className="ticket-section" hidden={fold.collapsed}>
        <nav
          className="ticket-list project-list"
          aria-label="Projects"
          onKeyDownCapture={moveByKeys}
          {...{ [VIM.list]: true }}
        >
          {groups.map(({ project, known, items, tally, splits: shownSplits }) => (
            <ProjectGroup
              key={project.path}
              project={project}
              items={items}
              splits={shownSplits}
              tally={tally}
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
