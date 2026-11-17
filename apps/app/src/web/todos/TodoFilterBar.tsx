import type { Project } from '@visor/shared/types';
import { Input } from '@visor/ui/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Search } from 'lucide-react';
import type { ComponentType, FC } from 'react';
import {
  Radio,
  RadioGroup,
  SearchField,
  ToggleButton,
  ToggleButtonGroup,
} from 'react-aria-components';

import { ProjectIcon } from '@/web/chats/projects/ProjectIcon';
import { useDashboardPart } from '@/web/data/dashboard';
import { FilterMenu, type MenuOption } from '@/web/shared/filters/FilterMenu';
import { useFilterShortcut } from '@/web/shared/filters/useFilterShortcut';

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

const Count: FC<{ value?: number }> = ({ value }) =>
  value === undefined ? null : <span className="filter-chip-count">{value}</span>;

// One state at a time. Finished shows once an open to-do has finished work, or the address asks.
const StateChips: FC<BarProps> = ({ controls: { filters, setState }, counts }) => (
  <ToggleButtonGroup
    className="filter-chips todo-states"
    aria-label="State"
    selectionMode="single"
    disallowEmptySelection
    selectedKeys={[filters.state ?? 'all']}
    onSelectionChange={(keys) => {
      const [picked] = [...keys];

      setState(STATES.find(({ id }) => id === picked)?.id);
    }}
  >
    <ToggleButton id="all" className="filter-chip">
      All
      <Count value={counts?.open} />
    </ToggleButton>
    {STATES.filter(
      ({ id }) => id !== 'finished' || Boolean(counts?.states.finished) || filters.state === id,
    ).map(({ id, label }) => (
      <ToggleButton key={id} id={id} className="filter-chip">
        {label}
        <Count value={counts?.states[id]} />
      </ToggleButton>
    ))}
  </ToggleButtonGroup>
);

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

// A picked project keeps its place even when no open to-do counts under it any more, and each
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

// One or two picked go by name; more by how many.
const pickedSummary = (labels: readonly string[]) =>
  labels.length > 2 ? `${labels.length} projects` : labels.join(', ');

const WhereFilters: FC<BarProps> = ({ controls, counts }) => {
  const projects = useDashboardPart((dashboard) => dashboard.projects).data ?? [];

  return (
    <div className="todo-where">
      <FilterMenu
        label="Projects"
        placeholder="Projects"
        options={projectChoices(counts?.projects ?? [], controls.filters.projects, projects)}
        value={controls.filters.projects}
        onChange={controls.setProjects}
        clearable={false}
        triggerClassName="filter-chip todo-projects"
        summary={pickedSummary}
      />
      <ToggleButton
        className="filter-chip"
        isSelected={controls.filters.show === 'general'}
        onChange={controls.setGeneral}
      >
        General
        <Count value={counts?.general} />
      </ToggleButton>
    </div>
  );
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
 * A compact search, the states, then the project picks and General after a divider, in one line
 * that wraps when narrow: one pane, its controls a row for Vim.
 */
export const TodoFilterBar: FC<BarProps> = ({ controls, counts }) => {
  const input = useFilterShortcut();

  return (
    <div
      className="todo-filters"
      role="group"
      aria-label="Filter todos"
      {...{ [VIM.pane]: true, [VIM.controls]: true }}
    >
      <SearchField
        className="search-field search-field-inline todo-search"
        aria-label="Search todos"
        value={controls.filters.q}
        onChange={controls.search}
      >
        <Search size={17} />
        <Input
          id={TODO_SEARCH}
          noPasswordManager
          ref={input}
          placeholder="Search or a ticket key"
        />
      </SearchField>
      <StateChips controls={controls} counts={counts} />
      <span className="todo-filters-divider" aria-hidden="true" />
      <WhereFilters controls={controls} counts={counts} />
    </div>
  );
};
