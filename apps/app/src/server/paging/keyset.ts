type Keyed = { at: string; key: string };

// oxlint-disable-next-line visor/comments -- locale order and code units disagree
// One plain code-unit order for sorting and for the cursor, so a page that ends among rows of the
// same millisecond picks up exactly where it stopped, where a locale's order would disagree.
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const newestFirst = (a: Keyed, b: Keyed) => compare(b.at, a.at) || compare(a.key, b.key);

// oxlint-disable-next-line visor/comments -- ISO 8601 times have no spaces
// The cursor is the last row's time and key; an ISO time has no space in it.
const cursorOf = ({ at, key }: Keyed) => `${at} ${key}`;

const after = (cursor: string) => {
  const space = cursor.includes(' ') ? cursor.indexOf(' ') : cursor.length;
  const last = { at: cursor.slice(0, space), key: cursor.slice(space + 1) };

  return (row: Keyed) => newestFirst(row, last) > 0;
};

export const keysetPage = <R>(
  rows: readonly R[],
  keyed: (row: R) => Keyed,
  { cursor, limit }: { cursor?: string | undefined; limit: number },
) => {
  const sorted = rows.toSorted((a, b) => newestFirst(keyed(a), keyed(b)));
  const isAfter = cursor ? after(cursor) : undefined;
  const start = isAfter ? sorted.findIndex((row) => isAfter(keyed(row))) : 0;
  const page = start < 0 ? [] : sorted.slice(start, start + limit);
  const last = page.at(-1);
  const more = start >= 0 && start + limit < sorted.length;

  return { page, total: sorted.length, next: more && last ? cursorOf(keyed(last)) : undefined };
};
