import { CONVERSATION_ROOM, DEVICE_PANE_WIDTH } from '@visor/shared/layout/desktop-layout';
import { latest, persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

export type SidePaneKind = 'browser' | 'device';

export type SidePaneVisibility = {
  shown: boolean;
  label: string;
  pending?: boolean;
  toggle: () => void;
};

const DEFAULT_WIDTH: Record<SidePaneKind, number | undefined> = {
  browser: undefined,
  device: DEVICE_PANE_WIDTH,
};

type SidePanes = {
  widths: Partial<Record<SidePaneKind, number>>;
  open: Partial<Record<string, Partial<Record<SidePaneKind, boolean>>>>;
};

const sidePanes = persistedStore<SidePanes>({
  key: 'visor:runs:side-panes',
  defaults: { widths: {}, open: {} },
  schema: z.object({
    widths: z.record(z.string(), z.number().check(z.positive())),
    open: z.record(z.string(), z.record(z.string(), z.boolean())),
  }),
});

export const useSidePaneWidth = (kind: SidePaneKind) =>
  useStore(sidePanes, (state) => state.widths[kind] ?? DEFAULT_WIDTH[kind]);

export const setSidePaneWidth = (kind: SidePaneKind, width: number) =>
  sidePanes.setState({ widths: { ...latest(sidePanes).widths, [kind]: width } });

export const useSidePaneOpen = (kind: SidePaneKind, ticketKey: string) =>
  useStore(sidePanes, (state) => state.open[ticketKey]?.[kind]);

export const setSidePaneOpen = (kind: SidePaneKind, ticketKey: string, open: boolean) => {
  const { open: all } = latest(sidePanes);

  sidePanes.setState({ open: { ...all, [ticketKey]: { ...all[ticketKey], [kind]: open } } });
};

export const sidePaneRoom = (available: number) =>
  Math.round(Math.max(available / 2, available - CONVERSATION_ROOM));

export const fitPaneWidth = (preferred: number | undefined, width: number, beside = 0) => {
  if (preferred === undefined || width <= 0) return preferred;

  return Math.min(preferred, sidePaneRoom(Math.max(width - beside, 0)));
};
