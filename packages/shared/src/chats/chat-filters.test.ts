import { describe, expect, it } from 'bun:test';

import { showsFilters } from '../filters/filter-choices';
import { generalTicket } from '../home/dashboard.fixture';
import {
  applyConversationFilters,
  CHAT_FILTERS,
  filterMenu,
  filterOptions,
  WORK_FILTERS,
} from './chat-filters';
import type { FilterGroup } from './chat-filters';
import fixtures from './chat-filters.fixtures.json';
import { needsOwner } from './ticket';
import type { Ticket } from './ticket';

const onBoard = (paths: readonly string[]) =>
  fixtures.projects.filter(({ path }) => paths.includes(path));

const sets = [
  ['web Work', WORK_FILTERS.web, fixtures.work],
  ['phone Work', WORK_FILTERS.phone, fixtures.work],
  ['Chats', CHAT_FILTERS, fixtures.chats],
] as const;

describe.each(sets)('%s', (_, groups: readonly FilterGroup[], set) => {
  const rows = set.rows.map((row) => ({ ...generalTicket, ...row }) as Ticket);

  const options = (chosen: string[]) => filterOptions(groups, rows, chosen, fixtures.projects);

  const headings = new Set(groups.map(({ label }) => label));

  it('needs you where the phone does', () => {
    expect(rows.filter(needsOwner).map(({ key }) => key)).toEqual(set.waiting);
  });

  it.each(set.cases)('keeps rows chosen by %p', ({ chosen, keys }) => {
    expect(applyConversationFilters(options(chosen), rows, chosen).map(({ key }) => key)).toEqual(
      keys,
    );
  });

  it.each(set.menus)(
    'counts and hides choices over %p',
    ({ counted, board, chosen, shows, sections }) => {
      const listed = rows.filter(({ key }) => counted.includes(key));

      const shown = filterMenu(
        filterOptions(groups, listed, chosen, onBoard(board)),
        listed,
        chosen,
      );

      expect(
        shown.map(({ label, options: choices }) => ({
          label,
          options: choices.map(({ id, label: name, count, disabled }) => ({
            id,
            label: name,
            count,
            ...(disabled && { disabled }),
          })),
        })),
      ).toEqual(sections.filter(({ label }) => headings.has(label)));
      expect(
        showsFilters(
          shown.flatMap(({ options: choices }) => choices),
          chosen,
        ),
      ).toBe(shows);
    },
  );
});
