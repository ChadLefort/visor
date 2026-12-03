import { Input } from '@visor/ui/controls/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Search } from 'lucide-react';
import { SearchField } from 'react-aria-components';

import { FilterMenu } from './FilterMenu';
import type { FilterOption } from './filters';
import { useFilterShortcut } from './useFilterShortcut';

type FilterChipsProps<Id extends string> = {
  label: string;
  options: FilterOption<Id>[];
  total: number;
  value: readonly string[];
  onChange: (value: Id[]) => void;
  iconOnly?: boolean;
  clearable?: boolean;
};

export const FilterChips = <Id extends string>({
  label,
  options,
  total,
  value,
  onChange,
  iconOnly,
  clearable,
}: FilterChipsProps<Id>) => {
  const chosen = new Set(value);

  const shown = options.filter(
    (option) => chosen.has(option.id) || (option.count > 0 && option.count < total),
  );

  if (!shown.length && !value.length) return null;

  return (
    <FilterMenu
      label={label}
      options={shown}
      value={value}
      onChange={onChange}
      iconOnly={iconOnly}
      clearable={clearable}
    />
  );
};

type FilterSelectProps = {
  label: string;
  all: string;
  options: FilterOption[];
  value: readonly string[];
  onChange: (value: string[]) => void;
  clearable?: boolean;
};

export const FilterSelect = ({
  label,
  all,
  options,
  value,
  onChange,
  clearable,
}: FilterSelectProps) => {
  if (options.length < 2 && !value.length) return null;

  return (
    <FilterMenu
      label={label}
      placeholder={all}
      options={options}
      value={value}
      onChange={onChange}
      clearable={clearable}
    />
  );
};

type FilterBarProps<Id extends string> = {
  what: string;
  filter: string;
  onFilter: (filter: string) => void;
  chips: Omit<FilterChipsProps<Id>, 'label'>;
};

export const FilterBar = <Id extends string>({
  what,
  filter,
  onFilter,
  chips,
}: FilterBarProps<Id>) => {
  const input = useFilterShortcut();

  return (
    <div className="filter-bar" {...{ [VIM.pane]: true, [VIM.controls]: true }}>
      <SearchField
        className="search-field search-field-inline"
        aria-label={`Filter ${what}`}
        value={filter}
        onChange={onFilter}
      >
        <Search size={17} />
        <Input noPasswordManager ref={input} placeholder={`Filter ${what}`} />
      </SearchField>
      <FilterChips label={`Show ${what}`} {...chips} />
    </div>
  );
};

type FilteredEmptyProps = { what: string };

export const FilteredEmpty = ({ what }: FilteredEmptyProps) => (
  <div className="filtered-empty" role="status">
    <p>No {what} match this search and filter.</p>
  </div>
);
