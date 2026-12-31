import { expect, it } from 'bun:test';

import { renderToStaticMarkup } from 'react-dom/server';

import { JiraWatcher } from './WorkspaceStatus';

const LAST_POLL = '2026-10-28T12:00:00.000Z';

const watcher = (enabled: boolean) =>
  renderToStaticMarkup(<JiraWatcher jira={{ enabled, baseline: true, lastPoll: LAST_POLL }} />);

it('shows the last Jira poll only while the watcher is on', () => {
  expect(watcher(true)).toContain('Last poll');
  expect(watcher(false)).toBe('');
});
