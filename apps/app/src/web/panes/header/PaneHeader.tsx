import { definition } from '@visor/shared/navigation/keybindings';
import type { KeyAction } from '@visor/shared/navigation/keybindings';
import { PANE_LIMITS } from '@visor/shared/panes/window-panes';
import { useContextMenu } from '@visor/ui/context-menu/ContextMenu';
import type { ContextMenuItem } from '@visor/ui/context-menu/ContextMenu';
import { IconButton } from '@visor/ui/controls/controls';
import { keyLabel } from '@visor/ui/keys/keymap';
import {
  AppWindow,
  ArrowLeftRight,
  ChevronLeft,
  Columns2,
  Equal,
  Maximize2,
  Minimize2,
  Rows2,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { PointerEvent } from 'react';

import { stepRouterHistory } from '~/web/code/hooks';
import { RexStatusMark } from '~/web/rex/window/RexStatusMark';

import { carryPane } from '../drag/pane-drag';
import { change, close, even, maximize, split } from '../stage/actions';
import { movePane } from '../tabs/tab-actions';
import { tabOf } from '../tabs/tab-state';
import { usePaneWindow } from '../window/pane-window';
import { usePaneFace } from './pane-face';
import './assets/pane-header.css';

const item = (action: KeyAction, icon: LucideIcon, onAction: () => void): ContextMenuItem => ({
  id: action,
  label: definition(action).label,
  icon,
  shortcut: keyLabel(action),
  onAction,
});

const onButton = (target: EventTarget) =>
  target instanceof Element && Boolean(target.closest('button'));

const tabName = (name: string | undefined, at: number) => [`Tab ${at + 1}`, name].join(' ').trim();

const useTabMoves = (id: string, alone: boolean): ContextMenuItem[] => {
  const tabs = usePaneWindow(({ split }) => split?.tabs) ?? [];
  const here = usePaneWindow(({ split }) => split && tabOf(split, id)?.id);

  const others = tabs.flatMap((tab, at) =>
    tab.id === here
      ? []
      : [{ id: tab.id, label: tabName(tab.name, at), onAction: () => movePane(id, tab.id) }],
  );

  return [
    ...(alone
      ? []
      : [
          {
            id: 'to-new-tab',
            label: 'Move to new tab',
            icon: AppWindow,
            isDisabled: tabs.length >= PANE_LIMITS.workspaces,
            onAction: () => movePane(id),
          },
        ]),
    ...(others.length > 0 ? [{ id: 'to-tab', label: 'Move to tab', items: others }] : []),
  ];
};

const useHeaderActions = (id: string) => {
  const maximized = usePaneWindow(({ split }) => split?.layout.maximized === id);
  const alone = usePaneWindow(({ split }) => split?.layout.root === id);
  const toTabs = useTabMoves(id, alone);
  const asking = usePaneWindow(({ split }) => split?.contents[id]?.kind === 'empty');

  const toRight = item('panes.split-right', Columns2, () => void split('right', id));
  const toDown = item('panes.split-down', Rows2, () => void split('down', id));

  const toChange = asking
    ? undefined
    : item('panes.change-content', ArrowLeftRight, () => change(id));

  const toClose = item('panes.close', X, () => close(id));
  const toEven = alone ? undefined : item('panes.even', Equal, even);

  const toMaximize = alone
    ? undefined
    : {
        ...item('panes.maximize', maximized ? Minimize2 : Maximize2, () => maximize(id)),
        ...(maximized && { label: 'Restore panes' }),
      };

  return {
    alone,
    buttons: [toChange, toRight, toDown, toMaximize, toClose].filter(
      (button) => button !== undefined,
    ),
    menu: [[toRight, toDown, toMaximize], [toChange, toEven], toTabs, [toClose]],
  };
};

export const PaneHeader = ({ id }: { id: string }) => {
  const content = usePaneWindow(({ split }) => split?.contents[id]);
  const focused = usePaneWindow(({ split }) => split?.layout.focused === id);
  const { icon: Icon, title, detail, status, back } = usePaneFace(content);
  const { alone, buttons, menu } = useHeaderActions(id);
  const tabbed = usePaneWindow(({ split }) => (split?.tabs.length ?? 1) > 1);
  const openMenu = useContextMenu();

  const carry = (event: PointerEvent<HTMLElement>) => {
    if ((!alone || tabbed) && !onButton(event.target)) {
      carryPane(event, id, { title, icon: Icon });
    }
  };

  return (
    <div
      className="pane-header"
      data-context-menu
      data-focused={focused || undefined}
      onPointerDown={carry}
      onDoubleClick={(event) => {
        if (!alone && !onButton(event.target)) maximize(id);
      }}
      onContextMenu={(event) => openMenu?.(event, menu)}
    >
      {back && content?.kind === 'page' && (
        <IconButton
          label="Back"
          className="pane-header-back"
          onPress={() => stepRouterHistory(content.router.history, 'back')}
        >
          <ChevronLeft size={15} />
        </IconButton>
      )}
      <Icon size={14} className="pane-header-icon" aria-hidden />
      <span className="pane-header-title">{title}</span>
      {detail && <span className="pane-header-detail">{detail}</span>}
      {status && <RexStatusMark status={status} />}
      <div className="pane-header-actions">
        {buttons.map(({ id: action, label, icon: ActionIcon, onAction }) => (
          <IconButton
            key={action}
            label={label}
            className={action.startsWith('panes.split-') ? 'pane-header-split' : undefined}
            onPress={onAction}
          >
            {ActionIcon && <ActionIcon size={14} />}
          </IconButton>
        ))}
      </div>
    </div>
  );
};
