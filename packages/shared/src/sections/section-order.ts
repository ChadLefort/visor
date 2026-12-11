import * as z from 'zod/mini';

import type { Ticket } from '../chats/ticket';
import { moveWithin, PlaceSchema } from '../order/order';
import { projectSection, sectionOf } from './sections';
import type { Section, SectionId } from './sections';

const KeySchema = z.string().check(z.minLength(1), z.maxLength(4096));

export const MoveRowSchema = z.strictObject({
  key: KeySchema,
  target: KeySchema,
  place: PlaceSchema,
});

export type RowMove = z.infer<typeof MoveRowSchema>;

export type SavedOrder = Readonly<Record<string, readonly string[]>>;

type Row = Pick<Ticket, 'key' | 'kind' | 'repository' | 'createdAt'>;

const newestFirst = (rows: readonly Row[]) =>
  rows.toSorted((a, b) => b.createdAt.localeCompare(a.createdAt));

export const placeRows = (rows: readonly Row[], saved: SavedOrder) => {
  const home = new Map(rows.map((row) => [row.key, sectionOf(row)]));

  return [...new Set(home.values())].map((id): Section => {
    const kept = (Object.hasOwn(saved, id) ? saved[id] : undefined) ?? [];
    const placed = new Set(kept.filter((key) => (home.get(key) ?? id) === id));

    const fresh = newestFirst(rows).flatMap((row) =>
      home.get(row.key) === id && !placed.has(row.key) ? [row.key] : [],
    );

    return { id, keys: [...fresh, ...placed] };
  });
};

export const orderedSections = (
  rows: readonly Row[],
  projects: readonly string[],
  saved: SavedOrder,
): Section[] => {
  const placed = new Map(placeRows(rows, saved).map(({ id, keys }) => [id, keys]));
  const shown = new Set(rows.map((row) => row.key));

  const ids = new Set<SectionId>([
    'chats',
    'unsorted',
    ...projects.map(projectSection),
    ...newestFirst(rows).map(sectionOf),
  ]);

  return [...ids].map((id) => ({
    id,
    keys: (placed.get(id) ?? []).filter((key) => shown.has(key)),
  }));
};

export const moveRow = (sections: readonly Section[], { key, ...placement }: RowMove) => {
  const next = moveWithin(
    sections.map((section) => section.keys),
    key,
    placement,
  );

  return next && sections.map((section, index) => ({ ...section, keys: next[index] ?? [] }));
};
