import { Input } from '@visor/ui/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Search } from 'lucide-react';
import type { FC } from 'react';
import {
  Radio,
  RadioGroup,
  SearchField,
  ToggleButton,
  ToggleButtonGroup,
} from 'react-aria-components';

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

// A picked project keeps its place even when no open to-do counts under it any more.
const projectChoices = (options: readonly MenuOption[], picked: readonly string[]) => [
  ...options,
  ...picked
    .filter((id) => !options.some((option) => option.id === id))
    .map((id) => ({ id, label: id.split('/').findLast(Boolean) ?? id, count: 0 })),
];

const WhereFilters: FC<BarProps> = ({ controls, counts }) => (
  <div className="todo-where">
    <FilterMenu
      label="Projects"
      placeholder="All projects"
      options={projectChoices(counts?.projects ?? [], controls.filters.projects)}
      value={controls.filters.projects}
      onChange={controls.setProjects}
      clearable={false}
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

const GroupBy: FC<{ controls: TodoFilterControls }> = ({ controls }) => (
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
 * Search, the project picks and grouping, then the states: one pane, its controls a row for Vim.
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
          placeholder="Search todos or a ticket key"
        />
      </SearchField>
      <WhereFilters controls={controls} counts={counts} />
      <GroupBy controls={controls} />
      <StateChips controls={controls} counts={counts} />
    </div>
  );
};
