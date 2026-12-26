import { usePaneFace } from '../header/pane-face';
import { usePaneWindow } from '../window/pane-window';
import type { PaneTab } from '../window/pane-window';
import { panesOf } from './tab-state';

export const TAB_KEYS = [
  'panes.tab-1',
  'panes.tab-2',
  'panes.tab-3',
  'panes.tab-4',
  'panes.tab-5',
  'panes.tab-6',
  'panes.tab-7',
  'panes.tab-8',
  'panes.last-tab',
] as const;

export const useTabName = (tab: PaneTab) => {
  const lead = tab.layout.maximized ?? panesOf(tab)[0] ?? '';
  const content = usePaneWindow(({ split }) => split?.contents[lead]);
  const { title } = usePaneFace(content);
  const automatic = content?.kind === 'empty' ? 'New tab' : title;

  return { name: tab.name ?? automatic, automatic };
};
