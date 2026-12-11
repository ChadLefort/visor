import { SYMBOL_MAP_WIDTH } from '@visor/editor/layout';
import { persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

const FOLDS = {
  sidebarCollapsed: z.boolean(),
  detailsHidden: z.boolean(),
  unsortedCollapsed: z.boolean(),
  pinnedCollapsed: z.boolean(),
  assignedCollapsed: z.boolean(),
  chatsCollapsed: z.boolean(),
  projectsCollapsed: z.boolean(),
  priorityCollapsed: z.boolean(),
  workingCollapsed: z.boolean(),
  snoozedCollapsed: z.boolean(),
  archivedCollapsed: z.boolean(),
  calendarDayHidden: z.boolean(),
};

export type LayoutFold = keyof typeof FOLDS;

const LayoutSchema = z.object({
  ...FOLDS,
  foldedProjects: z.record(z.string(), z.literal(true)),
  openProjects: z.record(z.string(), z.literal(true)),
  openRuns: z.record(z.string(), z.boolean()),
  sidebarWidths: z.object({ navigation: z.nullable(z.number()), details: z.nullable(z.number()) }),
  terminalHeight: z.number().check(z.positive()),
  symbolMapWidth: z.number().check(z.gte(SYMBOL_MAP_WIDTH.min), z.lte(SYMBOL_MAP_WIDTH.max)),
});

export type Layout = z.infer<typeof LayoutSchema>;

const withFold = (projects: Record<string, true>, path: string, folded: boolean) => {
  const { [path]: _, ...rest } = projects;

  return folded ? { ...rest, [path]: true as const } : rest;
};

export const layout = persistedStore<Layout>({
  key: 'visor:layout:preferences',
  defaults: {
    sidebarCollapsed: false,
    detailsHidden: false,
    unsortedCollapsed: false,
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
  schema: z.partial(LayoutSchema),
});

export const setFold = (fold: LayoutFold, folded: boolean) => {
  const change: Partial<Layout> = {};

  change[fold] = folded;
  layout.setState(change);
};

export const setProjectOpen = (path: string, open: boolean) =>
  layout.setState(({ openProjects }) => ({ openProjects: withFold(openProjects, path, open) }));

export const setProjectFolded = (path: string, folded: boolean) =>
  layout.setState(({ foldedProjects }) => ({
    foldedProjects: withFold(foldedProjects, path, folded),
  }));

export const setRunsOpen = (key: string, open: boolean) =>
  layout.setState(({ openRuns }) => ({ openRuns: { ...openRuns, [key]: open } }));

export const setSymbolMapWidth = (symbolMapWidth: number) => layout.setState({ symbolMapWidth });

export const useDetailsHidden = () => {
  const hidden = useStore(layout, (state) => state.detailsHidden);

  return [hidden, () => setFold('detailsHidden', !hidden)] as const;
};
