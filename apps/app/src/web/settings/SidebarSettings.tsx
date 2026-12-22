import { DIVIDER, railOrder, viewById } from '@visor/shared/navigation/views';
import type { RailEntry, ViewId } from '@visor/shared/navigation/views';
import { Plus, X } from 'lucide-react';
import type { FC } from 'react';
import { Button, SwitchButton, SwitchField } from 'react-aria-components';

import { ReorderKeys, ReorderList, ReorderRow } from '~/web/order/ReorderList';
import { VIEW_ICONS } from '~/web/views/view-icons';

import type { SettingsGroupProps } from './draft';
import { turnFailure, useSettingChanges } from './setting-changes';
import { railRows } from './sidebar-rows';
import type { RailRow } from './sidebar-rows';
import './assets/sidebar-settings.css';

type ViewRowProps = {
  id: ViewId;
  on: boolean;
  disabled: boolean;
  onToggle: (on: boolean) => void;
};

const ViewRow: FC<ViewRowProps> = ({ id, on, disabled, onToggle }) => {
  const { title, railLabel = title, note, locked } = viewById(id);
  const Icon = VIEW_ICONS[id];

  return (
    <>
      <Icon size={18} aria-hidden="true" className="rail-row-icon" />
      <span className="reorder-text">
        <strong>{railLabel}</strong>
        <span>{note}</span>
      </span>
      {locked ? (
        <span className="rail-row-locked">Always on</span>
      ) : (
        <SwitchField
          aria-label={`Show ${railLabel}`}
          isSelected={on}
          isDisabled={disabled}
          onChange={onToggle}
        >
          <SwitchButton className="switch">
            <span className="switch-track" aria-hidden="true" />
          </SwitchButton>
        </SwitchField>
      )}
    </>
  );
};

type DividerRowProps = { disabled: boolean; onRemove: () => void };

const DividerRow: FC<DividerRowProps> = ({ disabled, onRemove }) => (
  <>
    <span className="rail-row-divider" aria-hidden="true">
      <span>Divider</span>
    </span>
    <Button
      className="icon-button"
      aria-label="Remove divider"
      isDisabled={disabled}
      onPress={onRemove}
    >
      <X size={16} aria-hidden="true" />
    </Button>
  </>
);

const useRailOrder = ({ value, onChange }: Pick<SettingsGroupProps, 'value' | 'onChange'>) => {
  const rows = railRows(railOrder(value.sidebarOrder));
  const off = value.sidebarOff ?? [];
  const changes = useSettingChanges();
  const setOrder = (order?: RailEntry[]) => onChange({ sidebarOrder: order });

  return {
    rows,
    off,
    setOrder,
    reorder: (ids: string[]) =>
      setOrder(ids.flatMap((id) => rows.find((row) => row.id === id)?.entry ?? [])),
    toggle: (id: ViewId, on: boolean) => {
      const { title, railLabel = title } = viewById(id);

      changes.list('sidebarOff', id, !on, turnFailure(on, `the ${railLabel} view`));
    },
    reset: () => {
      setOrder(undefined);

      if (off.length) changes.set('sidebarOff', undefined, 'turn every view back on');
    },
  };
};

type RailRowItemProps = {
  row: RailRow;
  off: boolean;
  disabled: boolean;
  onRemove: () => void;
  onToggle: (id: ViewId, on: boolean) => void;
};

const RailRowItem: FC<RailRowItemProps> = ({ row, off, disabled, onRemove, onToggle }) => {
  const { id, entry } = row;
  const name = entry === DIVIDER ? 'Divider' : (viewById(entry).railLabel ?? viewById(entry).title);

  return (
    <ReorderRow
      id={id}
      name={name}
      data-setting-id={entry === DIVIDER ? undefined : `sidebar.${entry}`}
      data-divider={entry === DIVIDER || undefined}
      data-off={off || undefined}
    >
      {entry === DIVIDER ? (
        <DividerRow disabled={disabled} onRemove={onRemove} />
      ) : (
        <ViewRow id={entry} on={!off} disabled={disabled} onToggle={(on) => onToggle(entry, on)} />
      )}
    </ReorderRow>
  );
};

type RailActionsProps = { disabled: boolean; onAdd: () => void; onReset: () => void };

const RailActions: FC<RailActionsProps> = ({ disabled, onAdd, onReset }) => (
  <div className="reorder-actions">
    <ReorderKeys />
    <Button
      className="button button-quiet"
      isDisabled={disabled}
      onPress={onAdd}
      data-setting-id="sidebar.addDivider"
    >
      <Plus size={16} aria-hidden="true" />
      Add divider
    </Button>
    <Button
      className="button button-quiet"
      isDisabled={disabled}
      onPress={onReset}
      data-setting-id="sidebar.reset"
    >
      Reset to default
    </Button>
  </div>
);

export const SidebarSettings: FC<SettingsGroupProps> = (group) => {
  const { disabled } = group;

  const { rows, off, setOrder, reorder, toggle, reset } = useRailOrder(group);

  return (
    <>
      <p className="settings-section-description">
        Turning a feature off hides it everywhere and stops its reminders.
      </p>
      <ReorderList label="Rail order" rows={rows} disabled={disabled} onReorder={reorder}>
        {(row) => (
          <RailRowItem
            row={row}
            off={row.entry !== DIVIDER && off.includes(row.entry)}
            disabled={disabled}
            onRemove={() =>
              setOrder(rows.filter(({ id }) => id !== row.id).map(({ entry }) => entry))
            }
            onToggle={toggle}
          />
        )}
      </ReorderList>
      <RailActions
        disabled={disabled}
        onAdd={() => setOrder([...rows.map(({ entry }) => entry), DIVIDER])}
        onReset={reset}
      />
    </>
  );
};
