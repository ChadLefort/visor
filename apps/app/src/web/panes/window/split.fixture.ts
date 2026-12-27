import { restoreAfterTest } from '@visor/testing/render.fixture';

import { paneWindow } from './pane-window';
import type { PageRouter, PaneContent, SplitState } from './pane-window';

const FRAME = { x: 0, y: 0, width: 1200, height: 800 };

export const splitTabs = <const Names extends readonly string[]>(...names: Names) => {
  const tabs = names.map((id) => ({
    id: `tab-${id}`,
    layout: { root: id, focused: id, focusOrder: [id] },
  }));

  const show = (index: number, contents?: Record<string, PaneContent>) => {
    const tab = tabs[index];

    if (!tab) throw new Error('No such tab.');

    const split: SplitState = {
      tabs,
      tab: tab.id,
      layout: tab.layout,
      contents: contents ?? paneWindow.getState().split?.contents ?? {},
      order: names,
      room: FRAME,
      frames: {},
      page: undefined,
      // oxlint-disable-next-line visor/comments -- none of these panes shows a page
      router: {} as PageRouter,
    };

    paneWindow.setState({ split });
  };

  restoreAfterTest(() => paneWindow.setState({ split: undefined }));
  show(0, {});

  return names.map((_, index) => ({ show: () => show(index) })) as {
    [Index in keyof Names]: { show: () => void };
  };
};
