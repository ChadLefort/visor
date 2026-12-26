import { closePane } from '@visor/shared/panes/pane-layout';
import type { PaneLayout } from '@visor/shared/panes/pane-layout';
import { leaves } from '@visor/shared/panes/pane-tree';

import type { PaneTab, SplitState } from '../window/pane-window';

type Change = Partial<SplitState>;

export const panesOf = ({ layout }: PaneTab) => leaves(layout.root);

export const tabOf = ({ tabs }: SplitState, pane: string) =>
  tabs.find((tab) => panesOf(tab).includes(pane));

export const relaid = ({ tabs, tab: shown }: SplitState, id: string, layout: PaneLayout): Change =>
  id === shown
    ? { layout }
    : { tabs: tabs.map((tab) => (tab.id === id ? { ...tab, layout } : tab)) };

export const withTab = (
  { tabs, contents, order }: SplitState,
  tab: PaneTab,
  added: SplitState['contents'],
  at = tabs.length,
): Change => ({
  tabs: tabs.toSpliced(at, 0, tab),
  tab: tab.id,
  layout: tab.layout,
  contents: { ...contents, ...added },
  order: [...order, ...panesOf(tab)],
});

export const contentsOf = ({ contents }: SplitState, tab: PaneTab): SplitState['contents'] =>
  Object.fromEntries(
    panesOf(tab).flatMap((pane) => {
      const content = contents[pane];

      return content ? [[pane, content]] : [];
    }),
  );

// oxlint-disable-next-line visor/comments -- the Mac app shows the tab before a closed one too
export const withoutTabs = (split: SplitState, gone: readonly string[], next?: string) => {
  const tabs = split.tabs.filter(({ id }) => !gone.includes(id));
  const at = split.tabs.findIndex(({ id }) => id === split.tab);
  const before = split.tabs.slice(0, at).toReversed();

  const tab = [split.tab, next, ...before.map(({ id }) => id), tabs[0]?.id]
    .map((id) => tabs.find((other) => other.id === id))
    .find(Boolean);

  if (!tab) return undefined;

  const kept = new Set(tabs.flatMap(panesOf));

  return {
    tabs,
    tab: tab.id,
    layout: tab.layout,
    contents: Object.fromEntries(Object.entries(split.contents).filter(([pane]) => kept.has(pane))),
    order: split.order.filter((pane) => kept.has(pane)),
    picking: undefined,
  };
};

// oxlint-disable-next-line visor/comments -- the pane keeps its place in the DOM, so its page isn't drawn anew
export const movedInto = (split: SplitState, pane: string, to: PaneTab): Change => {
  const from = tabOf(split, pane);
  const rest = from && closePane(from.layout, pane);

  const tabs = split.tabs.flatMap((tab) => {
    if (tab.id === to.id) return [to];

    if (tab.id !== from?.id) return [tab];

    return rest ? [{ ...tab, layout: rest }] : [];
  });

  return {
    tabs: tabs.includes(to) ? tabs : [...tabs, to],
    tab: to.id,
    layout: to.layout,
    picking: undefined,
  };
};
