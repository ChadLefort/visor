import { persistedStore } from '@visor/ui/state/persisted';
import { createContext } from 'react';
import * as z from 'zod/mini';

export const RUN_PANEL_TABS = ['details', 'changes', 'history'] as const;

export type RunPanelTab = (typeof RUN_PANEL_TABS)[number];

export const runPanelTab = persistedStore<{ tab: RunPanelTab }>({
  key: 'visor:runs:panel',
  defaults: { tab: 'details' },
  schema: z.object({ tab: z.enum(RUN_PANEL_TABS) }),
});

export const tabFor = (tab: RunPanelTab, current: RunPanelTab) =>
  tab !== 'details' && current !== 'details' ? current : tab;

export type RunPanelControl = {
  open: boolean;
  tab: RunPanelTab;
  toggle: (tab: RunPanelTab) => void;
  show: (tab: RunPanelTab) => void;
};

export const RunPanelContext = createContext<RunPanelControl>({
  open: false,
  tab: 'details',
  toggle: () => {},
  show: () => {},
});
