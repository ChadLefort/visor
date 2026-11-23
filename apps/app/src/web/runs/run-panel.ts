import { persistedStore } from '@visor/ui/state/persisted';
import { createContext } from 'react';

export const RUN_PANEL_TABS = ['details', 'changes', 'history'] as const;

export type RunPanelTab = (typeof RUN_PANEL_TABS)[number];

const isTab = (value: unknown): value is RunPanelTab => RUN_PANEL_TABS.some((tab) => tab === value);

/** The tab the conversation's panel showed last, on this device, which every conversation opens on. */
export const runPanelTab = persistedStore<{ tab: RunPanelTab }>({
  key: 'visor:runs:panel',
  defaults: { tab: 'details' },
  accept: (value): value is { tab: RunPanelTab } =>
    typeof value === 'object' && value !== null && 'tab' in value && isTab(value.tab),
});

/** The tab to show for a press of `tab`'s button: Git's keeps whichever of its tabs was open. */
export const tabFor = (tab: RunPanelTab, current: RunPanelTab) =>
  tab !== 'details' && current !== 'details' ? current : tab;

/** The conversation's one panel on the right: whether it shows, on which tab, and its buttons' press. */
export type RunPanelControl = {
  open: boolean;
  tab: RunPanelTab;
  /** Opens the panel on `tab`, or closes it when that tab's button is pressed while it shows. */
  toggle: (tab: RunPanelTab) => void;
  /** Opens the panel on `tab`, whatever it showed. */
  show: (tab: RunPanelTab) => void;
};

export const RunPanelContext = createContext<RunPanelControl>({
  open: false,
  tab: 'details',
  toggle: () => {},
  show: () => {},
});
