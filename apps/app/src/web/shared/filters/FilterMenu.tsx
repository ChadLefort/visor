import { Button, IconButton } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { Check, ChevronDown, ListFilter, X } from 'lucide-react';
import { type FC, type Ref, useRef } from 'react';
import { Header, Menu, MenuItem, MenuSection, MenuTrigger, Text } from 'react-aria-components';

import type { FilterOption } from './filters';

/** A filter option; one without a count shows none, like a list not read yet. */
export type MenuOption<Id extends string = string> = Omit<FilterOption<Id>, 'count'> & {
  count?: number;
};

type ClearFiltersProps = { active: boolean; onClear: () => void };

export const ClearFilters: FC<ClearFiltersProps> = ({ active, onClear }) =>
  active ? (
    <IconButton label="Clear filters" className="filter-clear" onPress={onClear}>
      <X size={18} aria-hidden="true" />
    </IconButton>
  ) : null;

const selectedSummary = (labels: readonly string[]) =>
  labels.length > 2 ? `${labels.length} selected` : labels.join(', ');

/** How a trigger with text looks and says what's chosen, unless its page gives its own. */
type TriggerLook = {
  /** The trigger's classes, in place of the quiet button. */
  triggerClassName?: string;
  /** What the trigger says for the chosen options' labels. */
  summary?: (labels: readonly string[]) => string;
};

type FilterTriggerProps = TriggerLook & {
  ref: Ref<HTMLButtonElement>;
  label: string;
  placeholder: string;
  chosen: readonly string[];
  iconOnly: boolean;
};

const FilterTrigger: FC<FilterTriggerProps> = ({
  ref,
  label,
  placeholder,
  chosen,
  iconOnly,
  triggerClassName = 'button button-quiet filter-menu-trigger',
  summary = selectedSummary,
}) => (
  <Button
    ref={ref}
    className={iconOnly ? 'icon-button conversation-filter-trigger' : triggerClassName}
    aria-label={chosen.length ? `${label}: ${chosen.join(', ')}` : label}
    data-active={chosen.length > 0 || undefined}
  >
    {iconOnly ? (
      <>
        <ListFilter size={18} aria-hidden="true" />
        {chosen.length > 0 && (
          <span className="filter-trigger-count" aria-hidden="true">
            {chosen.length}
          </span>
        )}
      </>
    ) : (
      <>
        <span>{chosen.length ? summary(chosen) : placeholder}</span>
        <ChevronDown size={15} aria-hidden="true" />
      </>
    )}
  </Button>
);

type FilterOptionContentProps = { option: MenuOption; selected: boolean };

/** An option's icon, label, count and check, as every filter menu draws it. */
export const FilterOptionContent: FC<FilterOptionContentProps> = ({
  option: { label, icon: Icon, count },
  selected,
}) => (
  <>
    {Icon && <Icon size={16} />}
    <Text slot="label">{label}</Text>
    {count !== undefined && <span className="filter-chip-count">{count}</span>}
    <span className="filter-option-check" aria-hidden="true">
      {selected && <Check size={16} aria-hidden="true" />}
    </span>
  </>
);

const sections = <Id extends string>(options: readonly MenuOption<Id>[]) =>
  [...new Set(options.map(({ group }) => group))].map((group) => ({
    group,
    options: options.filter((option) => option.group === group),
  }));

type FilterOptionsProps<Id extends string> = {
  label: string;
  options: readonly MenuOption<Id>[];
  value: readonly string[];
  onChange: (value: Id[]) => void;
};

// Choices toggle with the menu left open, so several can be picked in one go.
const FilterOptions = <Id extends string>({
  label,
  options,
  value,
  onChange,
}: FilterOptionsProps<Id>) => (
  <Menu
    className="filter-menu"
    aria-label={label}
    selectionMode="multiple"
    shouldCloseOnSelect={false}
    selectedKeys={value}
    // Only options it shows come back, so a choice gone from the list lets go on the next change.
    onSelectionChange={(keys) =>
      onChange(options.flatMap(({ id }) => (keys === 'all' || keys.has(id) ? [id] : [])))
    }
  >
    {sections(options).map(({ group, options: grouped }, index) => (
      <MenuSection key={group ?? ''} aria-label={index ? group : undefined}>
        {index === 0 && <Header>{label}</Header>}
        {grouped.map((option) => (
          <MenuItem key={option.id} id={option.id} textValue={option.label}>
            {({ isSelected }) => <FilterOptionContent option={option} selected={isSelected} />}
          </MenuItem>
        ))}
      </MenuSection>
    ))}
  </Menu>
);

type FilterMenuProps<Id extends string> = TriggerLook & {
  label: string;
  options: readonly MenuOption<Id>[];
  value: readonly string[];
  onChange: (value: Id[]) => void;
  placeholder?: string;
  iconOnly?: boolean;
  clearable?: boolean;
};

export const FilterMenu = <Id extends string>({
  label,
  options,
  value,
  onChange,
  placeholder = label,
  iconOnly = false,
  clearable = true,
  triggerClassName,
  summary,
}: FilterMenuProps<Id>) => {
  const trigger = useRef<HTMLButtonElement>(null);
  const chosen = value.map((id) => options.find((option) => option.id === id)?.label ?? id);

  return (
    <span className="filter-control">
      <MenuTrigger>
        <FilterTrigger
          ref={trigger}
          iconOnly={iconOnly}
          label={label}
          placeholder={placeholder}
          chosen={chosen}
          triggerClassName={triggerClassName}
          summary={summary}
        />
        <ResponsivePopover
          title={label}
          className="popover filter-popover"
          placement={iconOnly ? 'bottom start' : 'bottom end'}
        >
          <FilterOptions label={label} options={options} value={value} onChange={onChange} />
        </ResponsivePopover>
      </MenuTrigger>
      {clearable && (
        <ClearFilters
          active={value.length > 0}
          onClear={() => {
            onChange([]);
            trigger.current?.focus();
          }}
        />
      )}
    </span>
  );
};
