import { expect, it } from 'bun:test';

import { SECTIONS } from './sections';
import { searchSettings } from './settings-search';
import cases from './settings-search.fixtures.json';

it('finds controls by their labels and pages by their search terms', () => {
  const found = searchSettings(SECTIONS, '  todo rem  ');

  expect(found.map(({ section }) => section.id)).toEqual(['notifications']);
  expect(found[0]?.results.map(({ label }) => label)).toEqual(['Todo reminders']);
  expect(searchSettings(SECTIONS, 'cdp').map(({ section }) => section.id)).toEqual(['browser']);
  expect(searchSettings(SECTIONS, '   ')).toEqual([]);
});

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

it('finds the workflow’s pull request and command settings as results of their own', () => {
  const [drafts] = searchSettings(SECTIONS, 'as drafts');
  const [commands] = searchSettings(SECTIONS, 'check the work');

  expect(drafts?.results).toEqual([
    { label: 'Open pull requests as drafts', setting: 'stages.draft' },
  ]);
  expect(commands?.results).toEqual([
    { label: 'Commands that check the work', setting: 'stages.commands' },
  ]);
});

it('finds the workflows and each Jira key’s workflow as results of their own', () => {
  const [stages] = searchSettings(SECTIONS, 'workflows');
  const [jira] = searchSettings(SECTIONS, "key's workflow");

  expect(stages?.results).toContainEqual({ label: 'Workflows', setting: 'stages.workflows' });
  expect(jira?.results).toEqual([
    { label: "Each project key's workflow", setting: 'jiraWorkflows' },
  ]);
});

it('finds the Councils group by its label, its page by what Pi calls a council, and a stage’s', () => {
  expect(
    searchSettings(SECTIONS, 'council').map(({ section, results }) => [section.id, results]),
  ).toEqual([
    [
      'instructions',
      [
        { label: 'Instructions and subagents' },
        { label: 'Councils', setting: 'instructions.councils' },
      ],
    ],
    ['stages', [{ label: 'Council', setting: 'stages.council' }]],
  ]);
  expect(searchSettings(SECTIONS, 'BESTOFN').map(({ section }) => section.id)).toEqual([
    'instructions',
  ]);
  expect(searchSettings(SECTIONS, 'best of n').map(({ section }) => section.id)).toEqual([
    'instructions',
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
