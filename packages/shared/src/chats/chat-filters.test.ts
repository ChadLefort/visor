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

const names = new Map(fixtures.projects.map(({ path, name }) => [path, name]));

const sets = [
  ['web Work', WORK_FILTERS.web, fixtures.work],
  ['phone Work', WORK_FILTERS.phone, fixtures.work],
  ['Chats', CHAT_FILTERS, fixtures.chats],
] as const;

describe.each(sets)('%s', (_, groups: readonly FilterGroup[], set) => {
  const rows = set.rows.map((row) => ({ ...generalTicket, ...row }) as Ticket);

  const options = (chosen: string[]) =>
    filterOptions(groups, rows, chosen, (path) => names.get(path));

  const headings = new Set(groups.map(({ label }) => label));

  it('needs you where the phone does', () => {
    expect(rows.filter(needsOwner).map(({ key }) => key)).toEqual(set.waiting);
  });

  it.each(set.cases)('keeps rows chosen by %p', ({ chosen, keys }) => {
    expect(applyConversationFilters(options(chosen), rows, chosen).map(({ key }) => key)).toEqual(
      keys,
    );
  });

  it.each(set.menus)('counts and hides choices over %p', ({ counted, chosen, shows, sections }) => {
    const shown = filterMenu(
      options(chosen),
      rows.filter(({ key }) => counted.includes(key)),
      chosen,
    );

    expect(
      shown.map(({ label, options: choices }) => ({
        label,
        options: choices.map(({ id, label: name, count }) => ({ id, label: name, count })),
      })),
    ).toEqual(sections.filter(({ label }) => headings.has(label)));
    expect(
      showsFilters(
        shown.flatMap(({ options: choices }) => choices),
        chosen,
      ),
    ).toBe(shows);
  });
});
