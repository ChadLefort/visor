import { Button } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { ChevronDown, ListFilter } from 'lucide-react';
import type { FC } from 'react';
import { Header, type Key, Menu, MenuItem, MenuSection, MenuTrigger } from 'react-aria-components';

import { FilterOptionContent } from '@/web/shared/filters/FilterMenu';

import { type CapabilityItem, type Scope, SCOPES, type Show, shows } from './capability-list';

type CapabilityMenuProps = {
  /** What the list holds, plural and lowercase, like "tools". */
  noun: string;
  items: readonly CapabilityItem[];
  show: Show;
  /** Only a list whose items reach some conversations and not others offers Applies to. */
  scoped: boolean;
  scope: Scope | undefined;
  onShow: (show: Show) => void;
  onScope: (scope: Scope | undefined) => void;
};

const only = (keys: 'all' | Set<Key>) => (keys === 'all' ? undefined : [...keys][0]);

// What the button says: the Show choice, and where the tools apply when that's narrowed too.
const choiceLabel = (noun: string, show: Show, scope: Scope | undefined) => {
  const shown = { all: `All ${noun}`, on: 'On', off: 'Off' }[show];
  const where = SCOPES.find(({ id }) => id === scope)?.label;

  if (!where) return shown;

  return show === 'all' ? where : `${shown}, ${where.toLowerCase()}`;
};

type ChoiceSectionProps<Id extends string> = {
  title: string;
  options: { id: Id; label: string; count: number }[];
  value: Id | undefined;
  /** Show always has a choice; Applies to can have none. */
  required: boolean;
  onChange: (value: Id | undefined) => void;
};

const ChoiceSection = <Id extends string>({
  title,
  options,
  value,
  required,
  onChange,
}: ChoiceSectionProps<Id>) => (
  <MenuSection
    aria-label={title}
    selectionMode="single"
    disallowEmptySelection={required}
    selectedKeys={value ? [value] : []}
    onSelectionChange={(keys) => onChange(options.find(({ id }) => id === only(keys))?.id)}
  >
    <Header>{title}</Header>
    {options.map((option) => (
      <MenuItem key={option.id} id={option.id} textValue={option.label}>
        {({ isSelected }) => <FilterOptionContent option={option} selected={isSelected} />}
      </MenuItem>
    ))}
  </MenuSection>
);

/**
 * Narrows a capability list: a Show group of All, On and Off, and for tools an Applies to group,
 * which picking its choice again lets go of. Each count is what that choice would show, with the
 * other group's choice still applied.
 */
export const CapabilityMenu: FC<CapabilityMenuProps> = ({
  noun,
  items,
  show,
  scoped,
  scope,
  onShow,
  onScope,
}) => {
  const iconOnly = useIsMobile();
  const label = choiceLabel(noun, show, scope);

  const count = (next: Show, where: Scope | undefined) =>
    items.filter((item) => shows(item, next, where)).length;

  const showOptions = (
    [
      ['all', `All ${noun}`],
      ['on', 'On'],
      ['off', 'Off'],
    ] as const
  ).map(([id, text]) => ({ id, label: text, count: count(id, scope) }));

  return (
    <MenuTrigger>
      <Button
        className={
          iconOnly
            ? 'icon-button capability-menu-trigger'
            : 'button button-quiet capability-menu-trigger'
        }
        aria-label={`Show ${noun}: ${label}`}
        data-active={show !== 'all' || scope ? true : undefined}
      >
        {iconOnly ? (
          <ListFilter size={18} aria-hidden="true" />
        ) : (
          <>
            <span>{label}</span>
            <ChevronDown size={15} aria-hidden="true" />
          </>
        )}
      </Button>
      <ResponsivePopover title="Show" className="popover filter-popover" placement="bottom end">
        <Menu className="filter-menu capability-filter-menu" aria-label="Show">
          <ChoiceSection
            title="Show"
            options={showOptions}
            value={show}
            required
            onChange={(next) => {
              if (next) onShow(next);
            }}
          />
          {scoped && (
            <ChoiceSection
              title="Applies to"
              options={SCOPES.map((option) => ({ ...option, count: count(show, option.id) }))}
              value={scope}
              required={false}
              onChange={onScope}
            />
          )}
        </Menu>
      </ResponsivePopover>
    </MenuTrigger>
  );
};
