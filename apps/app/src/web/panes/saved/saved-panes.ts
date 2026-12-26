import type { PaneNode } from '@visor/shared/panes/pane-tree';
import { persistedStore } from '@visor/ui/state/persisted';
import { useEffect, useLayoutEffect } from 'react';
import * as z from 'zod/mini';

import { panes } from '../window/load-stage';
import { paneWindow, useCanSplit, usePaneWindow } from '../window/pane-window';
import type { PaneContent, SplitState } from '../window/pane-window';
import { SAVED_PANES_KEY } from './saved-key';

const WRITE_MS = 500;

const NodeSchema: z.ZodMiniType<PaneNode> = z.lazy(() =>
  z.union([
    z.string(),
    z.object({
      axis: z.enum(['row', 'column']),
      children: z.array(NodeSchema),
      shares: z.array(z.number()),
    }),
  ]),
);

const PaneSchema = z.object({
  href: z.optional(z.string()),
  shell: z.optional(z.string()),
  folder: z.optional(z.string()),
});

const SavedSchema = z.object({
  // oxlint-disable-next-line visor/comments -- at: the address the window showed, the only one restored
  at: z.optional(z.string()),
  layout: z.optional(
    z.object({
      root: NodeSchema,
      focused: z.string(),
      maximized: z.optional(z.string()),
      focusOrder: z.array(z.string()),
    }),
  ),
  contents: z.record(z.string(), PaneSchema),
});

export type SavedPanes = z.infer<typeof SavedSchema>;

const saved = persistedStore<SavedPanes>({
  key: SAVED_PANES_KEY,
  defaults: { contents: {} },
  schema: z.partial(SavedSchema),
});

const address = () => `${location.pathname}${location.search}`;

const savedFor = (at: string) => {
  const kept = saved.getState();

  return kept.at === at ? kept : undefined;
};

const keptPane = (content: PaneContent | undefined) => {
  if (content?.kind === 'page') return { href: content.router.history.location.href };

  if (content?.kind === 'terminal') return { shell: content.shell, folder: content.folder };

  return {};
};

const savePanes = ({ layout, contents, order }: SplitState) =>
  saved.setState({
    at: address(),
    layout: { ...layout, focusOrder: [...layout.focusOrder] },
    contents: Object.fromEntries(order.map((id) => [id, keptPane(contents[id])])),
  });

// oxlint-disable-next-line visor/comments -- the code loads while the session is checked, so restoring holds the page for less
if (typeof window !== 'undefined' && savedFor(address())) void panes().catch(() => {});

// oxlint-disable-next-line visor/comments -- the workspace mounts again after Settings, which is not a load
let looked = false;

const useRestore = () => {
  const allowed = useCanSplit();

  useLayoutEffect(() => {
    if (looked) return;

    looked = true;

    const kept = allowed ? savedFor(address()) : undefined;

    if (!kept) return;

    paneWindow.setState({ restoring: true });
    void panes()
      .then((actions) => actions.restore(kept))
      .catch(() => {})
      .finally(() => paneWindow.setState({ restoring: false }));
  }, [allowed]);
};

const useKeepSaved = () => {
  const app = usePaneWindow((state) => state.appRouter);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const write = () => {
      const { split, away, restoring } = paneWindow.getState();

      if (split && !away && !restoring) savePanes(split);
    };

    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(write, WRITE_MS);
    };

    // oxlint-disable-next-line visor/comments -- a page changing leaves the split as it was, not the address
    const offAddress = app?.history.subscribe(later);

    const offWindow = paneWindow.subscribe(({ split }, previous) => {
      if (split === previous.split) return;

      if (split) {
        later();
      } else {
        clearTimeout(timer);
        saved.clear();
      }
    });

    window.addEventListener('pagehide', write);

    return () => {
      clearTimeout(timer);
      offAddress?.();
      offWindow();
      window.removeEventListener('pagehide', write);
    };
  }, [app]);
};

export const useSavedPanes = () => {
  useRestore();
  useKeepSaved();
};
