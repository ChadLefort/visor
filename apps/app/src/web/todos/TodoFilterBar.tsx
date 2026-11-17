import type { Project } from '@visor/shared/types';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import type { ComponentType, FC } from 'react';
import { Radio, RadioGroup } from 'react-aria-components';

import { ProjectIcon } from '@/web/chats/projects/ProjectIcon';
import { useDashboardPart } from '@/web/data/dashboard';
import { FilterMenu, type MenuOption } from '@/web/shared/filters/FilterMenu';
import { SidebarSearch } from '@/web/shared/SidebarSearch';

import type { WorkState } from './todo-filters';
import { TODO_SEARCH, type TodoFilterControls } from './useTodoFilters';

const STATES: readonly { id: WorkState; label: string }[] = [
  { id: 'not-started', label: 'Not started' },
  { id: 'in-progress', label: 'In progress' },
  { id: 'needs-you', label: 'Needs you' },
  { id: 'finished', label: 'Finished' },
];

/** What the bar counts, once the list is read. */
type TodoFilterCounts = {
  open: number;
  states: Record<WorkState, number>;
  projects: MenuOption[];
  general: number;
};

type BarProps = { controls: TodoFilterControls; counts?: TodoFilterCounts };

const icons = new Map<string, ComponentType<{ size?: number }>>();

/**
 * A project's icon as a component, for a menu that takes one per option. Each look gets one
 * component that lasts, so a menu redrawn with the same projects keeps its icons.
 */
const projectIconOf = (project: Project) => {
  const key = [project.path, project.color, project.icon].join('\n');
  const known = icons.get(key);

  if (known) return known;

  const Icon: FC<{ size?: number }> = ({ size }) => <ProjectIcon project={project} size={size} />;

  icons.set(key, Icon);

  return Icon;
};

// A picked project keeps its place even when no open todo counts under it any more, and each
// shows its own icon in its colour.
const projectChoices = (
  options: readonly MenuOption[],
  picked: readonly string[],
  projects: readonly Project[],
) =>
  [
    ...options,
    ...picked
      .filter((id) => !options.some((option) => option.id === id))
      .map((id) => ({ id, label: id.split('/').findLast(Boolean) ?? id, count: 0 })),
  ].map((option) => {
    const project = projects.find((item) => item.path === option.id);

    return project ? { ...option, icon: projectIconOf(project) } : option;
  });

const GENERAL = 'general';
const stateId = (state: WorkState) => `state:${state}`;
const projectId = (path: string) => `project:${path}`;

// One menu holds the states, the projects and General, as ids it tells apart by their prefix.
const filterOptions = (
  { filters }: TodoFilterControls,
  counts: TodoFilterCounts | undefined,
  projects: readonly Project[],
): MenuOption[] => [
  // Finished shows once an open todo has finished work, or the address asks.
  ...STATES.filter(
    ({ id }) => id !== 'finished' || Boolean(counts?.states.finished) || filters.state === id,
  ).map(({ id, label }) => ({
    id: stateId(id),
    label,
    group: 'State',
    count: counts?.states[id],
  })),
  ...projectChoices(counts?.projects ?? [], filters.projects, projects).map((option) => ({
    ...option,
    id: projectId(option.id),
    group: 'Projects',
  })),
  { id: GENERAL, label: 'General', group: 'General', count: counts?.general },
];

const chosenIds = ({ filters }: TodoFilterControls) => [
  ...(filters.state ? [stateId(filters.state)] : []),
  ...filters.projects.map(projectId),
  ...(filters.show === 'general' ? [GENERAL] : []),
];

/**
 * Applies one toggle from the menu: a state replaces the one before, and General and project picks
 * stay alternatives, so picking one lets the other go.
 */
const applyChoice = (controls: TodoFilterControls, before: readonly string[], next: string[]) => {
  const toggled =
    next.find((id) => !before.includes(id)) ?? before.find((id) => !next.includes(id));

  if (!toggled) return;

  const added = next.includes(toggled);

  if (toggled.startsWith('state:')) {
    controls.setState(added ? STATES.find(({ id }) => stateId(id) === toggled)?.id : undefined);
  } else if (toggled === GENERAL) {
    controls.setGeneral(added);
  } else {
    controls.setProjects(
      next.flatMap((id) => (id.startsWith('project:') ? [id.slice('project:'.length)] : [])),
    );
  }
};

/** When or Project, beside the page's title. */
export const GroupBy: FC<{ controls: TodoFilterControls }> = ({ controls }) => (
  <RadioGroup
    className="todo-group-by"
    aria-label="Group by"
    orientation="horizontal"
    value={controls.byProject ? 'project' : 'when'}
    onChange={(value) => controls.setGroup(value === 'project' ? 'project' : 'when')}
  >
    <div className="segmented">
      <Radio className="segment" value="when">
        When
      </Radio>
      <Radio className="segment" value="project">
        Project
      </Radio>
    </div>
  </RadioGroup>
);

/**
 * The sidebar's search and filter buttons, at the right of the page's title: the field opens from
 * the search button and filters as it's typed, and the filter menu holds the states, the projects
 * and General. One pane, its controls a row for Vim.
 */
export const TodoFilterBar: FC<BarProps> = ({ controls, counts }) => {
  const projects = useDashboardPart((dashboard) => dashboard.projects).data ?? [];
  const chosen = chosenIds(controls);

  return (
    <div
      className="todo-filters"
      role="group"
      aria-label="Filter todos"
      {...{ [VIM.pane]: true, [VIM.controls]: true }}
    >
      <SidebarSearch
        label="Search todos"
        placeholder="Search todos…"
        shortcut="Search todos"
        inputId={TODO_SEARCH}
        value={controls.filters.q ?? ''}
        onChange={controls.search}
      >
        <FilterMenu
          label="Filter todos"
          options={filterOptions(controls, counts, projects)}
          value={chosen}
          onChange={(next) => applyChoice(controls, chosen, next)}
          iconOnly
        />
      </SidebarSearch>
    </div>
  );
};
