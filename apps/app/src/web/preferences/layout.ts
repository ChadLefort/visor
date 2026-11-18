import { SYMBOL_MAP_WIDTH } from '@visor/editor/layout';
import type { SidebarSide } from '@visor/shared/appearance/sidebar-widths';
import { slideSideColumn } from '@visor/ui/disclosure-motion';
import { hasFields, isBoolean, isRecordOf, persistedStore } from '@visor/ui/state/persisted';
import { useStore } from 'zustand';

const FOLDS = [
  'sidebarCollapsed',
  'detailsHidden',
  'ticketsCollapsed',
  'pinnedCollapsed',
  'assignedCollapsed',
  'chatsCollapsed',
  'projectsCollapsed',
  'priorityCollapsed',
  'workingCollapsed',
  'snoozedCollapsed',
  'archivedCollapsed',
  'calendarDayHidden',
] as const;

export type LayoutFold = (typeof FOLDS)[number];

/** How the dashboard is laid out on this device: what's folded away and how far things were dragged. */
export type Layout = Record<LayoutFold, boolean> & {
  /** The projects whose chats are folded away under their row. */
  foldedProjects: Record<string, true>;
  /** The projects whose chats are open under their card on the Projects page, which starts closed. */
  openProjects: Record<string, true>;
  /** Whether each orchestrator's runs show under its row, once the owner has said. */
  openRuns: Record<string, boolean>;
  /** Each sidebar's width, or null while it's at its default. */
  sidebarWidths: Record<SidebarSide, number | null>;
  terminalHeight: number;
  symbolMapWidth: number;
};

const isWidth = (value: unknown) => value === null || typeof value === 'number';

const isHeight = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const isMapWidth = (value: unknown): value is number =>
  typeof value === 'number' && value >= SYMBOL_MAP_WIDTH.min && value <= SYMBOL_MAP_WIDTH.max;

const isLayout = (value: unknown): value is Layout =>
  hasFields<Layout>(value, {
    ...Object.fromEntries(FOLDS.map((fold) => [fold, isBoolean])),
    foldedProjects: (field) => isRecordOf(field, (entry): entry is true => entry === true),
    openProjects: (field) => isRecordOf(field, (entry): entry is true => entry === true),
    openRuns: (field) => isRecordOf(field, isBoolean),
    sidebarWidths: (field) => isRecordOf(field, (entry): entry is number | null => isWidth(entry)),
    terminalHeight: isHeight,
    symbolMapWidth: isMapWidth,
  });

const withFold = (projects: Record<string, true>, path: string, folded: boolean) => {
  const { [path]: _, ...rest } = projects;

  return folded ? { ...rest, [path]: true as const } : rest;
};

export const layout = persistedStore<Layout>({
  key: 'visor:layout:preferences',
  defaults: {
    sidebarCollapsed: false,
    detailsHidden: false,
    ticketsCollapsed: false,
    pinnedCollapsed: false,
    assignedCollapsed: false,
    chatsCollapsed: false,
    projectsCollapsed: false,
    priorityCollapsed: false,
    workingCollapsed: false,
    snoozedCollapsed: false,
    archivedCollapsed: true,
    calendarDayHidden: false,
    foldedProjects: {},
    openProjects: {},
    openRuns: {},
    sidebarWidths: { navigation: null, details: null },
    terminalHeight: 320,
    symbolMapWidth: 280,
  },
  accept: isLayout,
});

export const setFold = (fold: LayoutFold, folded: boolean) => {
  const change: Partial<Layout> = {};

  change[fold] = folded;
  layout.setState(change);
};

/** Opens one project's chats under its card on the Projects page, or closes them. */
export const setProjectOpen = (path: string, open: boolean) =>
  layout.setState(({ openProjects }) => ({ openProjects: withFold(openProjects, path, open) }));

export const setProjectFolded = (path: string, folded: boolean) =>
  layout.setState(({ foldedProjects }) => ({
    foldedProjects: withFold(foldedProjects, path, folded),
  }));

/** Shows an orchestrator's runs under its row, or folds them away. */
export const setRunsOpen = (key: string, open: boolean) =>
  layout.setState(({ openRuns }) => ({ openRuns: { ...openRuns, [key]: open } }));

export const setSymbolMapWidth = (symbolMapWidth: number) => layout.setState({ symbolMapWidth });

// Hides the run details column beside the conversation, like the sidebar's collapse.
export const useDetailsHidden = () => {
  const hidden = useStore(layout, (state) => state.detailsHidden);

  return [
    hidden,
    () => slideSideColumn('.run-workspace', !hidden, () => setFold('detailsHidden', !hidden)),
  ] as const;
};
