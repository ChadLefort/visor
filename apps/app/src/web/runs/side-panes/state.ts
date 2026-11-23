import { isRecordOf, latest, persistedStore } from '@visor/ui/state/persisted';
import { useStore } from 'zustand';

import { CONVERSATION_ROOM } from '@/web/dashboard/resize/divider';

/** The panes that open beside a conversation: its browser, its device and its Git. */
export type SidePaneKind = 'browser' | 'device' | 'git';

/** What a side pane's toggle in the run's toolbar shows and does. */
export type SidePaneVisibility = {
  shown: boolean;
  label: string;
  pending?: boolean;
  toggle: () => void;
};

/** The narrowest the owner can drag a side pane. */
export const SIDE_PANE_MIN = 320;

// The device panel starts at a phone's width; the browser takes half the space until dragged.
const DEFAULT_WIDTH: Record<SidePaneKind, number | undefined> = {
  browser: undefined,
  device: 400,
  git: 380,
};

type SidePanes = {
  /** The width the owner dragged each pane to, which every conversation's pane takes. */
  widths: Partial<Record<SidePaneKind, number>>;
  /** Each conversation's panes the owner opened or put away, where that differs from the default. */
  open: Partial<Record<string, Partial<Record<SidePaneKind, boolean>>>>;
};

const isSize = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const isFlags = (value: unknown): value is Partial<Record<SidePaneKind, boolean>> =>
  isRecordOf(value, (flag): flag is boolean => typeof flag === 'boolean');

const sidePanes = persistedStore<SidePanes>({
  key: 'visor:runs:side-panes',
  defaults: { widths: {}, open: {} },
  accept: (value): value is SidePanes =>
    typeof value === 'object' &&
    value !== null &&
    'widths' in value &&
    'open' in value &&
    isRecordOf(value.widths, isSize) &&
    isRecordOf(value.open, isFlags),
});

export const useSidePaneWidth = (kind: SidePaneKind) =>
  useStore(sidePanes, (state) => state.widths[kind] ?? DEFAULT_WIDTH[kind]);

export const setSidePaneWidth = (kind: SidePaneKind, width: number) =>
  sidePanes.setState({ widths: { ...latest(sidePanes).widths, [kind]: width } });

/** Whether the owner opened or put away a conversation's pane, undefined until they do. */
export const useSidePaneOpen = (kind: SidePaneKind, ticketKey: string) =>
  useStore(sidePanes, (state) => state.open[ticketKey]?.[kind]);

export const setSidePaneOpen = (kind: SidePaneKind, ticketKey: string, open: boolean) => {
  const { open: all } = latest(sidePanes);

  sidePanes.setState({ open: { ...all, [ticketKey]: { ...all[ticketKey], [kind]: open } } });
};

/**
 * Takes a pane's width and open conversations from where they were kept before, unless the owner
 * set them here since. Temporary carry-over (round 4): remove once every install has run it.
 */
export const adoptSidePane = (
  kind: SidePaneKind,
  { width, open = {} }: { width?: number; open?: Partial<Record<string, true>> },
) => {
  const state = latest(sidePanes);
  const panes = { ...state.open };

  for (const [ticketKey, shown] of Object.entries(open))
    if (shown && panes[ticketKey]?.[kind] === undefined)
      panes[ticketKey] = { ...panes[ticketKey], [kind]: true };

  sidePanes.setState({
    widths:
      width && state.widths[kind] === undefined ? { ...state.widths, [kind]: width } : state.widths,
    open: panes,
  });
};

/** The most a side pane takes of `available`: all but the conversation's room, or half. */
export const sidePaneRoom = (available: number) =>
  Math.round(Math.max(available / 2, available - CONVERSATION_ROOM));

/**
 * A side pane's width in a workspace `width` wide, after the panes `beside` it, as far as the
 * conversation's room allows. Left out, the pane takes its default share.
 */
export const fitPaneWidth = (preferred: number | undefined, width: number, beside = 0) => {
  if (preferred === undefined || width <= 0) return preferred;

  return Math.min(preferred, sidePaneRoom(Math.max(width - beside, 0)));
};
