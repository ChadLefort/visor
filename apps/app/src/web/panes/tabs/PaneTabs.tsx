import { PANE_LIMITS } from '@visor/shared/panes/window-panes';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import type { ContextMenuSections } from '@visor/ui/context-menu/ContextMenu';
import { IconButton, Tooltip, TooltipTrigger } from '@visor/ui/controls/controls';
import { useKeyLabel } from '@visor/ui/keys/keymap';
import { ArrowLeft, ArrowRight, Copy, Pencil, Plus, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { ToggleButton, ToggleButtonGroup } from 'react-aria-components';
import { useStore } from 'zustand';

import { paneDrag } from '../drag/pane-drag';
import { closeTabs } from '../stage/actions';
import { usePaneWindow } from '../window/pane-window';
import type { PaneTab } from '../window/pane-window';
import {
  askTabName,
  closeOtherTabs,
  duplicateTab,
  endTabName,
  moveTab,
  nameTab,
  newTab,
  showTab,
} from './tab-actions';
import { carryTab, tabUnder } from './tab-drag';
import { TAB_KEYS, useTabName } from './tab-name';
import { panesOf } from './tab-state';
import './assets/pane-tabs.css';

type TabProps = { tab: PaneTab; number: number };

const Tab = ({ tab, number }: TabProps) => {
  const { name } = useTabName(tab);
  const key = useKeyLabel(TAB_KEYS[number - 1] ?? 'panes.last-tab');
  const held = useStore(paneDrag, (state) => state.tab === tab.id);
  const shown = usePaneWindow(({ split }) => split?.tab === tab.id);
  const element = useRef<HTMLSpanElement>(null);
  const more = panesOf(tab).length - 1;
  const label = [number, name, more > 0 && `+${more}`].filter(Boolean).join(' ');

  useEffect(() => {
    const strip = element.current?.closest('.pane-tabs');

    if (!shown || !strip) return undefined;

    const watcher = new ResizeObserver(() =>
      element.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
    );

    watcher.observe(strip);

    return () => watcher.disconnect();
  }, [shown]);

  return (
    <span
      ref={element}
      className="pane-tab"
      style={{ order: number }}
      data-pane-tab={tab.id}
      data-held={held || undefined}
      data-context-menu
    >
      <TooltipTrigger>
        <ToggleButton id={tab.id} className="pane-tab-face" aria-label={label}>
          <span className="pane-tab-number">{number}</span>
          <span className="pane-tab-name">{name}</span>
          {more > 0 && <span className="pane-tab-more">+{more}</span>}
        </ToggleButton>
        <Tooltip placement="bottom">{[name, key].filter(Boolean).join(' ')}</Tooltip>
      </TooltipTrigger>
      <span className="pane-tab-corner">
        <IconButton
          className="pane-tab-close"
          label="Close tab"
          excludeFromTabOrder
          preventFocusOnPress
          onPress={() => closeTabs([tab.id])}
        >
          <X size={12} />
        </IconButton>
      </span>
    </span>
  );
};

const TabField = ({ tab, number }: TabProps) => {
  const { name, automatic } = useTabName(tab);
  const shown = name.slice(0, PANE_LIMITS.workspaceName);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const input = field.current;

    input?.focus({ preventScroll: true });
    input?.select();

    // oxlint-disable-next-line visor/comments -- React sends no blur for a field it takes away, and in development it runs this once while the field is still there
    return () => {
      if (!input?.isConnected) endTabName();
    };
  }, []);

  const save = (next: string) => {
    if (next !== shown) {
      nameTab(tab.id, next === automatic.slice(0, PANE_LIMITS.workspaceName) ? '' : next);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;

    event.preventDefault();
    event.stopPropagation();

    if (event.key === 'Enter') save(event.currentTarget.value.trim());
    else event.currentTarget.value = shown;

    endTabName();
    showTab(tab.id);
  };

  return (
    <span className="pane-tab pane-tab-face pane-tab-field" style={{ order: number }}>
      <span className="pane-tab-number">{number}</span>
      <input
        ref={field}
        aria-label="Tab name"
        defaultValue={shown}
        maxLength={PANE_LIMITS.workspaceName}
        onKeyDown={onKeyDown}
        onBlur={({ currentTarget }) => {
          save(currentTarget.value.trim());
          endTabName();
        }}
      />
    </span>
  );
};

const menuOf = (id: string, at: number, count: number): ContextMenuSections => [
  [
    { id: 'rename', label: 'Rename', icon: Pencil, onAction: () => askTabName(id) },
    {
      id: 'duplicate',
      label: 'Duplicate',
      icon: Copy,
      isDisabled: count >= PANE_LIMITS.workspaces,
      onAction: () => void duplicateTab(id),
    },
  ],
  [
    {
      id: 'left',
      label: 'Move left',
      icon: ArrowLeft,
      isDisabled: at === 0,
      onAction: () => moveTab(id, -1),
    },
    {
      id: 'right',
      label: 'Move right',
      icon: ArrowRight,
      isDisabled: at === count - 1,
      onAction: () => moveTab(id, 1),
    },
  ],
  [
    { id: 'close', label: 'Close tab', icon: X, onAction: () => closeTabs([id]) },
    { id: 'close-others', label: 'Close other tabs', onAction: () => closeOtherTabs(id) },
  ],
];

export const PaneTabs = () => {
  const tabs = usePaneWindow(({ split }) => split?.tabs) ?? [];
  const shown = usePaneWindow(({ split }) => split?.tab) ?? '';
  const renaming = usePaneWindow((state) => state.renaming);
  const openMenu = useContextMenu();
  const newKey = useKeyLabel('panes.new-tab');
  const full = tabs.length >= PANE_LIMITS.workspaces;
  const clicked = useRef<string>(undefined);

  const numbered = tabs.map((tab, at) => ({ tab, number: at + 1 }));

  return (
    <div
      className="pane-tabs"
      onPointerDownCapture={carryTab}
      onClickCapture={({ detail, target }) => {
        if (detail === 1) clicked.current = tabUnder(target);
      }}
      onDoubleClick={({ target }) => {
        const id = tabUnder(target);

        // oxlint-disable-next-line visor/comments -- closing a tab slides the next one under a second click
        if (id && id === clicked.current) askTabName(id);
      }}
      onAuxClick={({ button, target }) => {
        const id = tabUnder(target);

        if (button === 1 && id) closeTabs([id]);
      }}
      onContextMenu={(event) => {
        const id = tabUnder(event.target);

        if (id) {
          openMenu?.(
            event,
            menuOf(
              id,
              tabs.findIndex((tab) => tab.id === id),
              tabs.length,
            ),
          );
        }
      }}
    >
      <ToggleButtonGroup
        className="pane-tab-list"
        aria-label="Tabs"
        selectionMode="single"
        disallowEmptySelection
        selectedKeys={[shown]}
        onSelectionChange={([id]) => {
          if (typeof id === 'string' && id !== shown) showTab(id);
        }}
      >
        {numbered.map(
          ({ tab, number }) =>
            tab.id !== renaming && <Tab key={tab.id} tab={tab} number={number} />,
        )}
      </ToggleButtonGroup>
      {numbered.map(
        ({ tab, number }) =>
          tab.id === renaming && <TabField key={tab.id} tab={tab} number={number} />,
      )}
      <IconButton
        className="pane-tab-new"
        label={
          full
            ? `${PANE_LIMITS.workspaces} tabs is the most`
            : ['New tab', newKey].filter(Boolean).join(' ')
        }
        isDisabled={full}
        onPress={() => void newTab()}
      >
        <Plus size={14} />
      </IconButton>
    </div>
  );
};
