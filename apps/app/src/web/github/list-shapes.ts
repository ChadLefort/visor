import { persistedStore } from '@visor/ui/state/persisted';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

import { COUNTED_TABS, LIST_TABS } from './tabs';

// What the GitHub lists looked like the last time they loaded on this device, so the next visit's
// skeleton has the same cards, rows, stacks and filters, and the lists land without moving.

const RowShapeSchema = z.object({
  labels: z.boolean(),
  /** A review or conflicts badge at the side, which sets the side's height on a phone. */
  badge: z.boolean(),
  /** The meta line's words, which set where it wraps on a phone. */
  meta: z.optional(z.array(z.string())),
});

const StackShapeSchema = z.object({
  stack: z.array(RowShapeSchema),
  open: z.boolean(),
  base: z.boolean(),
});

const EntryShapeSchema = z.union([RowShapeSchema, StackShapeSchema]);

const FilterSlotSchema = z.enum(['state', 'repo', 'label', 'workflow']);

const ListShapeSchema = z.object({
  groups: z.array(z.array(EntryShapeSchema)),
  filters: z.array(FilterSlotSchema),
});

const ListShapesSchema = z.object({
  login: z.nullable(z.string()),
  counts: z.partialRecord(z.enum(COUNTED_TABS), z.number()),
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

export const useListShapes = () => useStore(listShapes);

type Loaded = {
  tab: string;
  login?: string;
  counts?: ListShapes['counts'];
  deploys?: boolean;
  list?: ListShape;
};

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
