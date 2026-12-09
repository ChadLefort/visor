import { DIVIDER, railOrder, viewById } from '@visor/shared/navigation/views';
import type { RailEntry, ViewId } from '@visor/shared/navigation/views';
import { matchesAction, useKeyLabel } from '@visor/ui/keys/keymap';
import { GripVertical, Plus, X } from 'lucide-react';
import type { FC, KeyboardEvent } from 'react';
import {
  Button,
  DropIndicator,
  GridList,
  GridListItem,
  SwitchButton,
  SwitchField,
  useDragAndDrop,
} from 'react-aria-components';

import { VIEW_ICONS } from '~/web/views/view-icons';

import type { SettingsGroupProps } from './draft';
import { turnFailure, useSettingChanges } from './setting-changes';
import { moveRow, railRows, shiftRow } from './sidebar-rows';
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
      <span className="rail-row-text">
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

const useRailOrder = ({ value, onChange, disabled }: SettingsGroupProps) => {
  const rows = railRows(railOrder(value.sidebarOrder));
  const off = value.sidebarOff ?? [];
  const changes = useSettingChanges();
  const setOrder = (order?: RailEntry[]) => onChange({ sidebarOrder: order });

  const { dragAndDropHooks } = useDragAndDrop<RailRow>({
    isDisabled: disabled,
    getItems: (keys) => [...keys].map((key) => ({ 'text/plain': String(key) })),
    getAllowedDropOperations: () => ['move'],
    onReorder: ({ keys, target }) => {
      const [key] = [...keys];

      if (keys.size !== 1 || key === undefined || target.dropPosition === 'on') return;

      setOrder(moveRow(rows, String(key), String(target.key), target.dropPosition));
    },
    renderDropIndicator: (target) => <DropIndicator className="rail-drop" target={target} />,
  });

  // oxlint-disable-next-line visor/comments -- React Aria lists consume arrow keys to move focus
  // Capture, so the move keys reach the row before the list takes an arrow to move focus.
  const onKeyDownCapture = (event: KeyboardEvent<HTMLDivElement>) => {
    const row = event.target instanceof Element ? event.target.closest('[data-row]') : null;
    const key = row?.getAttribute('data-row');

    if (!key || disabled) return;

    const up = matchesAction(event, 'list.move-up');

    if (!up && !matchesAction(event, 'list.move-down')) return;

    event.preventDefault();
    event.stopPropagation();
    setOrder(shiftRow(rows, key, up ? -1 : 1));
  };

  return {
    rows,
    off,
    dragAndDropHooks,
    onKeyDownCapture,
    setOrder,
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
  const { key, entry } = row;
  const name = entry === DIVIDER ? 'Divider' : (viewById(entry).railLabel ?? viewById(entry).title);

  return (
    <GridListItem
      id={key}
      data-row={key}
      data-setting-id={entry === DIVIDER ? undefined : `sidebar.${entry}`}
      data-divider={entry === DIVIDER || undefined}
      data-off={off || undefined}
      textValue={name}
      className="rail-row"
    >
      <Button slot="drag" className="rail-drag" aria-label={`Move ${name}`}>
        <GripVertical size={16} aria-hidden="true" />
      </Button>
      {entry === DIVIDER ? (
        <DividerRow disabled={disabled} onRemove={onRemove} />
      ) : (
        <ViewRow id={entry} on={!off} disabled={disabled} onToggle={(on) => onToggle(entry, on)} />
      )}
    </GridListItem>
  );
};

type RailActionsProps = { disabled: boolean; onAdd: () => void; onReset: () => void };

const RailActions: FC<RailActionsProps> = ({ disabled, onAdd, onReset }) => {
  const up = useKeyLabel('list.move-up');
  const down = useKeyLabel('list.move-down');

  return (
    <div className="rail-actions">
      {up && down && (
        <span className="rail-keys">
          Keyboard: focus a row, then {up} or {down} to move it.
        </span>
      )}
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
};

export const SidebarSettings: FC<SettingsGroupProps> = (group) => {
  const { disabled } = group;

  const { rows, off, dragAndDropHooks, onKeyDownCapture, setOrder, toggle, reset } =
    useRailOrder(group);

  return (
    <>
      <p className="settings-section-description">
        Drag to reorder the rail and add dividers to group it. Turning a feature off hides it
        everywhere and stops its reminders.
      </p>
      {/* oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- It only hears the move keys on its rows, which keep their own roles. */}
      <div onKeyDownCapture={onKeyDownCapture}>
        <GridList
          aria-label="Rail order"
          className="rail-rows"
          items={rows}
          selectionMode="none"
          dragAndDropHooks={dragAndDropHooks}
          // A switch flip leaves the rows as they were, so the list would keep the old rendering.
          dependencies={[off, disabled]}
        >
          {(row) => (
            <RailRowItem
              row={row}
              off={row.entry !== DIVIDER && off.includes(row.entry)}
              disabled={disabled}
              onRemove={() =>
                setOrder(rows.filter(({ key }) => key !== row.key).map(({ entry }) => entry))
              }
              onToggle={toggle}
            />
          )}
        </GridList>
      </div>
      <RailActions
        disabled={disabled}
        onAdd={() => setOrder([...rows.map(({ entry }) => entry), DIVIDER])}
        onReset={reset}
      />
    </>
  );
};
