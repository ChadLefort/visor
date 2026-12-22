import { expect, test } from 'bun:test';

import type { CodeComment } from '../code/comments';
import { generalTicket } from '../home/dashboard.fixture';
import { commentSpot, placeThreads } from './place-threads';
import type { DiffPlace } from './place-threads';

const place = (more: Partial<DiffPlace> = {}): DiffPlace => ({
  scope: 'working',
  shows: (path, _side, line) => path === 'src/a.ts' && line <= 3,
  ...more,
});

const comment = (more: Partial<CodeComment> = {}): CodeComment => ({
  id: 'one',
  path: 'src/a.ts',
  line: 2,
  text: 'code',
  ...more,
});

const COMMIT = { scope: 'commit:abc1234', commit: 'abc1234' };

test('a comment goes on the last of its lines that shows, and nowhere when none do', () => {
  expect(commentSpot(place(), comment({ endLine: 9 }))).toEqual({
    file: 'src/a.ts',
    side: 'new',
    line: 3,
  });
  expect(commentSpot(place(), comment({ line: 4, endLine: 9 }))).toBeUndefined();
  expect(commentSpot(place(), comment({ path: 'src/b.ts' }))).toBeUndefined();
  expect(commentSpot(place(), comment({ whole: true }))).toBeUndefined();
});

test('a comment on a commit shows only in that commit, not where it is compared against', () => {
  expect(commentSpot(place(COMMIT), comment(COMMIT))).toBeDefined();
  expect(commentSpot(place({ scope: COMMIT.scope }), comment(COMMIT))).toBeUndefined();
  expect(commentSpot(place(COMMIT), comment())).toBeUndefined();
});

test('the agent comments on the files as they are, so not in a commit', () => {
  const agent = {
    comment: { id: 'c-1', path: 'src/a.ts', line: 1, endLine: 2, text: 'Look', at: '' },
    conversation: generalTicket,
    thread: { replies: [] },
  };

  const spots = (at: DiffPlace) => placeThreads(at, { sent: [], agent: [agent] }).agent;

  expect(spots(place())).toMatchObject([{ spot: { side: 'new', line: 2 } }]);
  expect(spots(place(COMMIT))).toEqual([]);
});
