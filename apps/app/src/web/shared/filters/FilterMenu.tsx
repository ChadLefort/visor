import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { Check, ChevronDown, ChevronRight, ListFilter, X } from 'lucide-react';
import { Fragment, useState } from 'react';
import type { FC } from 'react';
import {
  Button,
  Header,
  Menu,
  MenuItem,
  MenuSection,
  MenuTrigger,
  Separator,
  Text,
} from 'react-aria-components';
import type { Selection } from 'react-aria-components';

import type { FilterOption } from './filters';

export type MenuOption<Id extends string = string> = Omit<FilterOption<Id>, 'count'> & {
  count?: number;
  disabled?: boolean;
};

const selectedSummary = (labels: readonly string[]) =>
  labels.length > 2 ? `${labels.length} selected` : labels.join(', ');

type TriggerLook = {
  triggerClassName?: string;
  summary?: (labels: readonly string[]) => string;
};

type FilterTriggerProps = TriggerLook & {
  label: string;
  placeholder: string;
  chosen: readonly string[];
  iconOnly: boolean;
  disabled: boolean;
};

const FilterTrigger: FC<FilterTriggerProps> = ({
  label,
  placeholder,
  chosen,
  iconOnly,
  disabled,
  triggerClassName = 'button button-quiet filter-menu-trigger',
  summary = selectedSummary,
}) => (
  <Button
    className={iconOnly ? 'icon-button conversation-filter-trigger' : triggerClassName}
    aria-label={chosen.length ? `${label}: ${chosen.join(', ')}` : label}
    data-active={chosen.length > 0 || undefined}
    isDisabled={disabled}
  >
    {iconOnly ? (
      <>
        <ListFilter size={18} aria-hidden="true" />
        {chosen.length > 0 && (
          <span className="corner-count" aria-hidden="true">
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

const WITHOUT_FOLDING = 8;

type FilterOptionsProps<Id extends string> = {
  label: string;
  options: readonly MenuOption<Id>[];
  value: readonly string[];
  onChange: (value: Id[]) => void;
};

const labelsOf = (options: readonly MenuOption[], value: readonly string[]) =>
  options.filter(({ id }) => value.includes(id)).map((option) => option.label);

type FoldRowProps = {
  group: string;
  chosen: readonly string[];
  open: boolean;
  onPress: () => void;
};

const FoldRow: FC<FoldRowProps> = ({ group, chosen, open, onPress }) => (
  <MenuItem
    className="filter-fold"
    textValue={group}
    aria-label={[group, open ? 'open' : 'closed', ...chosen].join(', ')}
    onAction={onPress}
  >
    <span>{group}</span>
    <span className="filter-fold-chosen">{chosen.join(', ')}</span>
    <ChevronRight size={14} data-open={open || undefined} aria-hidden="true" />
  </MenuItem>
);

const FilterOptions = <Id extends string>({
  label,
  options,
  value,
  onChange,
}: FilterOptionsProps<Id>) => {
  const groups = sections(options);
  const folds = groups.length > 1 && options.length > WITHOUT_FOLDING;

  const [opened, setOpened] = useState(
    () => (groups.find((item) => labelsOf(item.options, value).length) ?? groups[0])?.group,
  );

  const toggle = (id: string) =>
    onChange(
      options.flatMap((option) =>
        value.includes(option.id) === (option.id !== id) ? [option.id] : [],
      ),
    );

  const choose = (keys: Selection) => {
    if (keys === 'all') return;

    const changed =
      [...keys].find((id) => !value.includes(String(id))) ?? value.find((id) => !keys.has(id));

    if (changed !== undefined) toggle(String(changed));
  };

  return (
    <Menu
      className="filter-menu"
      data-folds={folds || undefined}
      aria-label={label}
      shouldCloseOnSelect={false}
    >
      {groups.map(({ group = label, options: grouped }) => (
        <Fragment key={group}>
          {folds && (
            <FoldRow
              group={group}
              chosen={labelsOf(grouped, value)}
              open={opened === group}
              onPress={() => setOpened(opened === group ? undefined : group)}
            />
          )}
          {(!folds || opened === group) && (
            <MenuSection
              aria-label={group}
              selectionMode="multiple"
              selectedKeys={value}
              onSelectionChange={choose}
            >
              {!folds && <Header>{group}</Header>}
              {grouped.map((option) => (
                <MenuItem
                  key={option.id}
                  id={option.id}
                  textValue={option.label}
                  isDisabled={option.disabled}
                >
                  {({ isSelected }) => (
                    <FilterOptionContent option={option} selected={isSelected} />
                  )}
                </MenuItem>
              ))}
            </MenuSection>
          )}
        </Fragment>
      ))}
      {value.length > 0 && (
        <>
          <Separator />
          <MenuItem textValue="Clear filters" onAction={() => onChange([])}>
            <X size={16} aria-hidden="true" />
            <Text slot="label">Clear filters</Text>
          </MenuItem>
        </>
      )}
    </Menu>
  );
};

type FilterMenuProps<Id extends string> = TriggerLook & {
  label: string;
  options: readonly MenuOption<Id>[];
  value: readonly string[];
  onChange: (value: Id[]) => void;
  placeholder?: string;
  iconOnly?: boolean;
};

export const FilterMenu = <Id extends string>({
  label,
  options,
  value,
  onChange,
  placeholder = label,
  iconOnly = false,
  triggerClassName,
  summary,
}: FilterMenuProps<Id>) => {
  const chosen = value.map((id) => options.find((option) => option.id === id)?.label ?? id);

  return (
    <span className="filter-control">
      <MenuTrigger>
        <FilterTrigger
          iconOnly={iconOnly}
          disabled={options.length === 0 && value.length === 0}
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
    </span>
  );
};
