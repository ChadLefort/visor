import type { PaneSide } from '@visor/shared/panes/pane-tree';
import { useCommands } from '@visor/ui/commands/registry';
import {
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Equal,
  Maximize2,
  Pencil,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect } from 'react';
import type { RefObject } from 'react';

import { stepRouterHistory } from '~/web/code/hooks';

import { PaneDividers } from '../dividers/PaneDividers';
import { askTabName, closeTab, showTabAt, stepTab } from '../tabs/tab-actions';
import { TAB_KEYS } from '../tabs/tab-name';
import { paneCommand } from '../window/pane-command';
import { tiled, usePaneWindow } from '../window/pane-window';
import {
  change,
  close,
  enter,
  even,
  focusSide,
  grow,
  maximize,
  measure,
  moveSide,
  step,
} from './actions';

const SIDES: [PaneSide, LucideIcon][] = [
  ['left', ArrowLeft],
  ['right', ArrowRight],
  ['up', ArrowUp],
  ['down', ArrowDown],
];

const usePaneCommands = () => {
  const router = usePaneWindow(({ split }) => split?.router);

  const travel = (direction: 'back' | 'forward') => () => {
    if (router) stepRouterHistory(router.history, direction);
  };

  const arrows = SIDES.flatMap(([side, icon]) =>
    (
      [
        [`panes.focus-${side}`, focusSide],
        [`panes.move-${side}`, moveSide],
        [`panes.grow-${side}`, grow],
      ] as const
    ).map(([action, run]) => ({
      ...paneCommand(action, icon, () => run(side)),
      palette: false as const,
    })),
  );

  useCommands([
    paneCommand('panes.close', X, () => close()),
    paneCommand('panes.back', ChevronLeft, travel('back')),
    paneCommand('panes.forward', ChevronRight, travel('forward')),
    paneCommand('panes.previous', ChevronLeft, () => step(-1)),
    paneCommand('panes.next', ChevronRight, () => step(1)),
    paneCommand('panes.maximize', Maximize2, () => maximize()),
    paneCommand('panes.even', Equal, even),
    paneCommand('panes.change-content', ArrowLeftRight, () => change()),
    ...arrows,
  ]);
};

const useTabCommands = () => {
  const several = usePaneWindow(({ split }) => (split?.tabs.length ?? 1) > 1);

  const numbered = TAB_KEYS.map((action, at) => ({
    ...paneCommand(action, ChevronRight, () => showTabAt(action === 'panes.last-tab' ? -1 : at)),
    palette: false as const,
  }));

  useCommands(
    several
      ? [
          paneCommand('panes.rename-tab', Pencil, () => askTabName()),
          paneCommand('panes.close-tab', X, closeTab),
          paneCommand('panes.previous-tab', ChevronLeft, () => stepTab(-1)),
          paneCommand('panes.next-tab', ChevronRight, () => stepTab(1)),
          ...numbered,
        ]
      : [],
  );
};

const useFocusedPane = (area: RefObject<HTMLElement | null>) => {
  useEffect(() => {
    const element = area.current;

    if (!element) return undefined;

    const follow = ({ target }: Event) => {
      if (target instanceof Element) enter(target);
    };

    element.addEventListener('focusin', follow, true);
    element.addEventListener('pointerdown', follow, true);

    return () => {
      element.removeEventListener('focusin', follow, true);
      element.removeEventListener('pointerdown', follow, true);
    };
  }, [area]);
};

const useRoom = (area: RefObject<HTMLElement | null>, shown: boolean) => {
  useEffect(() => {
    const element = area.current;

    if (!element || !shown) return undefined;

    const watcher = new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = element;

      if (width > 0) measure({ x: 0, y: 0, width, height });
    });

    watcher.observe(element);

    return () => watcher.disconnect();
  }, [area, shown]);
};

export const PaneStage = ({ area }: { area: RefObject<HTMLElement | null> }) => {
  const shown = usePaneWindow(({ split }) => tiled(split));

  usePaneCommands();
  useTabCommands();
  useFocusedPane(area);
  useRoom(area, shown);

  return <PaneDividers area={area} />;
};
