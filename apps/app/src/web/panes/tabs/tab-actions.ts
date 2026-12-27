import { fitPane, paneLayout } from '@visor/shared/panes/pane-layout';
import type { PaneLayout } from '@visor/shared/panes/pane-layout';
import { renamed } from '@visor/shared/panes/pane-tree';
import { PANE_LIMITS } from '@visor/shared/panes/window-panes';
import { toast } from '@visor/ui/toasts/toast';

import {
  addTab,
  closeTabs,
  ELSEWHERE,
  focus,
  moveInto,
  pageRouter,
  refuse,
  reveal,
  revive,
} from '../stage/actions';
import { beside, commit, newId, soleOf } from '../stage/split-state';
import { startShell } from '../terminal/pane-shells';
import { paneWindow } from '../window/pane-window';
import type { PageRouter, PaneContent } from '../window/pane-window';
import { contentsOf, panesOf, tabOf } from './tab-state';

const state = () => paneWindow.getState().split;

export const newTab = async () => {
  const pane = newId();

  await addTab(({ tab }) => ({
    tab: { id: newId(), layout: paneLayout(pane) },
    contents: { [pane]: { kind: 'empty', from: tab } },
  }));
};

export const showTab = (id: string) => {
  const tab = state()?.tabs.find((other) => other.id === id);

  if (tab) focus(tab.layout.focused, { dom: true });
};

export const showTabAt = (at: number) => {
  const tab = state()?.tabs.at(at);

  if (tab) showTab(tab.id);
};

export const stepTab = (by: 1 | -1) => {
  const split = state();

  if (!split) return;

  const at = split.tabs.findIndex(({ id }) => id === split.tab);

  showTabAt((at + by) % split.tabs.length);
};

export const moveTab = (id: string, by: 1 | -1) => {
  const tabs = state()?.tabs ?? [];
  const at = tabs.findIndex((tab) => tab.id === id);
  const [tab, other] = [tabs[at], tabs[at + by]];

  if (tab && other) commit({ tabs: tabs.with(at, other).with(at + by, tab) });
};

export const nameTab = (id: string, name: string) =>
  commit({
    tabs: state()?.tabs.map((tab) => (tab.id === id ? { ...tab, name: name || undefined } : tab)),
  });

export const askTabName = (renaming = state()?.tab) => paneWindow.setState({ renaming });

export const endTabName = () => paneWindow.setState({ renaming: undefined });

export const closeTab = () => {
  const split = state();

  if (split) closeTabs([split.tab]);
};

export const closeOtherTabs = (id: string) =>
  closeTabs((state()?.tabs ?? []).flatMap((tab) => (tab.id === id ? [] : [tab.id])));

// oxlint-disable-next-line visor/comments -- to: a tab's id, or none for a tab of its own
export const movePane = (pane: string, to?: string) => {
  const split = state();
  const from = split && tabOf(split, pane);
  const target = split?.tabs.find(({ id }) => id === to);

  if (!from || from === target) return;

  if (!target) {
    if (panesOf(from).length > 1) moveInto(pane, { id: newId(), layout: paneLayout(pane) });

    return;
  }

  const layout = fitPane(target.layout, pane, beside(target.layout.focused), split.room);

  if (layout) moveInto(pane, { ...target, layout });
  else refuse(target.layout);
};

const copied = async (app: PageRouter, content: PaneContent): Promise<PaneContent> => {
  if (content.kind === 'empty') return { kind: 'empty' };

  if (content.kind === 'rex') return content;

  if (content.kind === 'terminal') {
    const { id: shell, folder } = await startShell({ kind: 'folder', path: content.folder });

    return { kind: 'terminal', shell, folder };
  }

  const { href } = content.router.history.location;

  return soleOf(app, href)
    ? { kind: 'empty', reason: ELSEWHERE }
    : { kind: 'page', router: pageRouter(app, href), ready: false };
};

const copiedLayout = (layout: PaneLayout, names: Record<string, string>): PaneLayout => {
  const to = (pane: string) => names[pane] ?? pane;

  return {
    root: renamed(layout.root, names),
    focused: to(layout.focused),
    maximized: layout.maximized && to(layout.maximized),
    focusOrder: layout.focusOrder.map(to),
  };
};

export const duplicateTab = async (id: string) => {
  const split = state();
  const { appRouter } = paneWindow.getState();
  const at = split?.tabs.findIndex((tab) => tab.id === id) ?? -1;
  const tab = split?.tabs[at];

  if (!appRouter || !tab) return;

  const names = Object.fromEntries(panesOf(tab).map((pane) => [pane, newId()]));

  try {
    const contents = Object.fromEntries(
      await Promise.all(
        Object.entries(contentsOf(split, tab)).map(
          async ([pane, content]) => [names[pane] ?? '', await copied(appRouter, content)] as const,
        ),
      ),
    );

    const layout = copiedLayout(tab.layout, names);
    const name = tab.name && `${tab.name} copy`.slice(0, PANE_LIMITS.workspaceName);

    const added = await addTab(() => ({
      tab: { id: newId(), name, layout },
      contents,
      at: at + 1,
    }));

    if (!added) return;

    reveal(layout.focused);

    await Promise.all(Object.entries(contents).map(([pane, content]) => revive(pane, content)));
  } catch (error) {
    toast.error("Couldn't duplicate the tab", { error });
  }
};
