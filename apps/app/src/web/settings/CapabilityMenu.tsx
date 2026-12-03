import { Button } from '@visor/ui/controls/controls';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { ChevronDown, ListFilter } from 'lucide-react';
import type { FC } from 'react';
import { Header, Menu, MenuItem, MenuSection, MenuTrigger } from 'react-aria-components';
import type { Key } from 'react-aria-components';

import { FilterOptionContent } from '~/web/shared/filters/FilterMenu';

import { SCOPES, shows } from './capability-list';
import type { CapabilityItem, Scope, Show } from './capability-list';

type CapabilityMenuProps = {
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
