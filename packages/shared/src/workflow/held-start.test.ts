import { expect, test } from 'bun:test';

import { heldStart } from './held-start';

const LINES = [
  { id: 'api', title: 'Move the API' },
  { id: 'web', title: 'Move the web app' },
];

type Readiness = Parameters<typeof heldStart>[1];

const waiting = (
  entries: Record<string, { state: 'blocked' | 'checking' | 'clones'; text: string }>,
): Readiness => new Map(Object.entries(entries));

const CHECKING = { state: 'checking', text: 'Checking Studio' } as const;
const BLOCKED = { state: 'blocked', text: "Tower didn't answer." } as const;
const CLONES = { state: 'clones', text: 'Studio clones the repository first.' } as const;

test('a split waits for a part that is blocked, and says which, before one still being checked', () => {
  expect(heldStart(LINES, waiting({ api: CHECKING, web: BLOCKED }))).toEqual({
    state: 'blocked',
    text: '"Move the web app" can\'t start yet. Tower didn\'t answer.',
  });
  expect(heldStart(LINES, waiting({ web: CHECKING }))).toEqual(CHECKING);
});

test('a split starts once every part is ready, or only clones first', () => {
  expect(heldStart(LINES, waiting({ web: CLONES }))).toBeUndefined();
  expect(heldStart(LINES, new Map())).toBeUndefined();
});
