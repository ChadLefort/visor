import * as z from 'zod/mini';

export const PlaceSchema = z.enum(['before', 'after']);

export type Place = z.infer<typeof PlaceSchema>;

export type Placement = { target: string; place: Place };

export const compareAscii = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

type Groups = readonly (readonly string[])[];

export const moveWithin = (groups: Groups, item: string, { target, place }: Placement) => {
  const group = groups.find((members) => members.includes(item));

  if (!group || item === target || !group.includes(target)) return undefined;

  const rest = group.filter((member) => member !== item);
  const moved = rest.toSpliced(rest.indexOf(target) + (place === 'after' ? 1 : 0), 0, item);

  return groups.map((members) => (members === group ? moved : [...members]));
};

export const dropPlacement = (groups: Groups, item: string, target: string) => {
  const group = groups.find((members) => members.includes(item)) ?? [];

  const placement: Placement = {
    target,
    place: group.indexOf(item) < group.indexOf(target) ? 'after' : 'before',
  };

  return moveWithin(groups, item, placement) && placement;
};

export const rowDrop = (
  pinned: readonly string[],
  sections: Groups,
  item: string,
  target: string | null,
): Placement | undefined => {
  const fromSection = !pinned.includes(item) && sections.some((keys) => keys.includes(item));

  if (target === null) {
    const [first] = pinned;

    return fromSection && first !== undefined ? { target: first, place: 'before' } : undefined;
  }

  if (fromSection && pinned.includes(target)) return { target, place: 'before' };

  return dropPlacement([pinned, ...sections], item, target);
};

export const stepPlacement = (groups: Groups, item: string, step: -1 | 1) => {
  const group = groups.find((members) => members.includes(item)) ?? [];
  const target = group[group.indexOf(item) + step];

  return target === undefined
    ? undefined
    : ({ target, place: step < 0 ? 'before' : 'after' } satisfies Placement);
};
