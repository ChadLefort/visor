import type { SearchQuery } from '@codemirror/search';
import type { EditorState } from '@codemirror/state';

// Past this many, the count says so rather than reading the rest of a huge file on every key.
const MAX_COUNTED = 5000;

/** How many times the query matches, and which of them is selected, if one is. */
export const matchCount = (state: EditorState, query: SearchQuery) => {
  if (!query.valid) return undefined;

  const { from, to } = state.selection.main;
  const cursor = query.getCursor(state);
  let total = 0;
  let current = 0;

  for (let next = cursor.next(); !next.done; next = cursor.next()) {
    total++;

    if (next.value.from === from && next.value.to === to) current = total;

    if (total === MAX_COUNTED) return { total, current, more: true };
  }

  return { total, current, more: false };
};

export const countText = (count: ReturnType<typeof matchCount>) => {
  if (!count) return '';

  if (!count.total) return 'No results';

  const total = count.more ? `${count.total}+` : String(count.total);

  return count.current ? `${count.current} of ${total}` : `${total} matches`;
};
