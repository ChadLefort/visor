import { expect, it } from 'bun:test';

import { SECTIONS } from './sections';
import { searchSettings } from './settings-search';
import cases from './settings-search.fixtures.json';

it('keeps a control link stable when its presentation label changes', () => {
  const notifications = SECTIONS.find(({ id }) => id === 'notifications');

  if (!notifications) throw new Error('Notifications section missing');

  const renamed = {
    ...notifications,
    settings: [{ id: 'todoNotifications' as const, label: 'Task alerts' }],
  };

  expect(searchSettings([renamed], 'task')[0]?.results).toEqual([
    { label: 'Task alerts', setting: 'todoNotifications' },
  ]);
});

it.each(cases)('finds $name', ({ query, found }) => {
  expect(
    searchSettings(SECTIONS, query).map(({ section, results }): (typeof found)[number] => ({
      section: section.id,
      results,
    })),
  ).toEqual(found);
});
