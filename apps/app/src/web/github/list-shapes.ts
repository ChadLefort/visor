import { persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

// What the GitHub lists looked like the last time they loaded on this device, so the next visit's
// skeleton has the same cards, rows, stacks and filters, and the lists land without moving.

const RowShapeSchema = z.object({
  /** A line of labels under the meta line. */
  labels: z.boolean(),
  /** A review or conflicts badge at the side, which sets the side's height on a phone. */
  badge: z.boolean(),
  /** The meta line's words, which set where it wraps on a phone. */
  meta: z.optional(z.array(z.string())),
});

const StackShapeSchema = z.object({
  stack: z.array(RowShapeSchema),
  /** Opened, its parts hang on a timeline; folded, it's one row. */
  open: z.boolean(),
  /** The timeline ends at the base branch. */
  base: z.boolean(),
});

const EntryShapeSchema = z.union([RowShapeSchema, StackShapeSchema]);

/** The filter menus beside the tabs that only show once there's something to choose. */
const FilterSlotSchema = z.enum(['state', 'repo', 'label', 'workflow']);

const ListShapeSchema = z.object({
  /** One card per repository, each with its rows and stacks. */
  groups: z.array(z.array(EntryShapeSchema)),
  filters: z.array(FilterSlotSchema),
});

const COUNTED = ['mine', 'review', 'all'] as const;

const LIST_TABS = [...COUNTED, 'actions'] as const;

const ListShapesSchema = z.object({
  login: z.nullable(z.string()),
  /** The tabs' counts of open pull requests. */
  counts: z.partialRecord(z.enum(COUNTED), z.number()),
  /** Whether the app's visor offered deploys. */
  deploys: z.nullable(z.boolean()),
  lists: z.partialRecord(z.enum(LIST_TABS), ListShapeSchema),
});

export type RowShape = z.infer<typeof RowShapeSchema>;

export type StackShape = z.infer<typeof StackShapeSchema>;

export type EntryShape = z.infer<typeof EntryShapeSchema>;

export type FilterSlot = z.infer<typeof FilterSlotSchema>;

export type ListShape = z.infer<typeof ListShapeSchema>;

export type ListTab = (typeof LIST_TABS)[number];

type ListShapes = z.infer<typeof ListShapesSchema>;

const labelled = { labels: true, badge: true };
const plain = { labels: false, badge: false };

// Before a list has ever loaded here: the usual lists, a stack of three under one repository and
// a pull request each in a couple more, so the first visit is close and every later one exact.
const STACK: StackShape = {
  stack: [labelled, labelled, { ...plain, badge: true }],
  open: true,
  base: true,
};

export const FIRST_SHAPES: Record<ListTab, ListShape> = {
  mine: { groups: [[STACK], [{ ...labelled, badge: false }]], filters: ['state', 'repo', 'label'] },
  review: { groups: [[labelled]], filters: [] },
  all: {
    groups: [[STACK], [labelled], [{ ...labelled, badge: false }]],
    filters: ['state', 'repo', 'label'],
  },
  actions: { groups: [[plain, plain, plain]], filters: ['state', 'workflow'] },
};

const listShapes = persistedStore<ListShapes>({
  key: 'visor:github:list-shapes',
  defaults: { login: null, counts: {}, deploys: null, lists: {} },
  accept: (value): value is ListShapes => ListShapesSchema.safeParse(value).success,
});

export const isListTab = (tab: string): tab is ListTab => LIST_TABS.some((item) => item === tab);

/** The lists as this device last saw them. */
export const useListShapes = () => useStore(listShapes);

type Loaded = {
  tab: string;
  login?: string;
  counts?: ListShapes['counts'];
  deploys?: boolean;
  list?: ListShape;
};

/** Keeps what loaded, for the next visit's skeleton; stores only when something changed. */
export const rememberShapes = ({ tab, login, counts, deploys, list }: Loaded) => {
  const current = listShapes.getState();

  const next: ListShapes = {
    login: login ?? current.login,
    counts: counts ?? current.counts,
    deploys: deploys ?? current.deploys,
    lists: list && isListTab(tab) ? { ...current.lists, [tab]: list } : current.lists,
  };

  if (JSON.stringify(next) !== JSON.stringify(current)) listShapes.setState(next);
};
