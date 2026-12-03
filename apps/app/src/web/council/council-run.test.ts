import { expect, it } from 'bun:test';

import { memberTitle } from '@visor/shared/agents/council';
import type { CouncilMember, CouncilRun } from '@visor/shared/agents/council';

import { changedWorkers, councilWorking, landedWords, memberMeta, roleLine } from './council-run';

const member = (change: Partial<CouncilMember>): CouncilMember => ({
  role: 'worker',
  number: 1,
  slot: 'w1',
  state: 'waiting',
  ...change,
});

const run = (change: Partial<CouncilRun>): CouncilRun => ({
  id: 'run-1',
  council: 'co-review',
  request: 'Review the branch',
  mode: 'review',
  phase: 'workers',
  members: [],
  reviews: [],
  startedAt: 0,
  ...change,
});

it('names members by role and number', () => {
  expect(memberTitle(member({ role: 'reviewer', number: 2 }))).toBe('Reviewer 2');
  expect(memberTitle(member({ role: 'apply' }))).toBe('Apply');
});

it('counts settled members, and says reviewers wait for the workers', () => {
  const working = run({
    members: [
      member({ state: 'done' }),
      member({ number: 2, state: 'running' }),
      member({ role: 'reviewer', slot: 'r1' }),
    ],
  });

  expect(roleLine(working, 'worker')).toBe('1 of 2 done');
  expect(roleLine(working, 'reviewer')).toBe('wait for the workers');
  expect(roleLine({ ...working, phase: 'reviewers' }, 'reviewer')).toBe('starting');
  expect(roleLine({ ...working, phase: 'failed' }, 'reviewer')).toBe('0 of 1 done');
  expect(councilWorking(working)).toBe(true);
  expect(councilWorking({ phase: 'done' })).toBe(false);
});

it('shows turns, tools, tokens and time, or the error', () => {
  const done = member({
    state: 'done',
    turns: 4,
    tools: 1,
    tokens: 12_400,
    startedAt: 0,
    endedAt: 83_000,
  });

  expect(memberMeta(done, 0)).toBe('4 turns · 1 tool · 12.4K tokens · 1m 23s');
  expect(memberMeta(member({ state: 'running', startedAt: 1000 }), 6000)).toBe('5s');
  expect(memberMeta(member({ state: 'failed', error: 'It ended without an answer.' }), 0)).toBe(
    'It ended without an answer.',
  );
});

it('says what a council that made changes landed, and offers only workers that changed something', () => {
  const pick = (decision: CouncilRun['decision']) => landedWords(run({ decision }), 'main-fix');

  expect(pick(undefined)).toBeUndefined();
  expect(pick({ choice: 'worker', worker: 2, state: 'failed', error: 'No.' })).toBeUndefined();
  expect(pick({ choice: 'worker', worker: 2, state: 'done' })).toBe(
    "Worker 2's changes landed on main-fix, uncommitted.",
  );
  expect(pick({ choice: 'plan', state: 'running' })).toBe(
    "The reviewers' plan is being applied to main-fix.",
  );
  expect(pick({ choice: 'none', state: 'running' })).toBeUndefined();
  expect(pick({ choice: 'none', state: 'done' })).toBe('Nothing was applied.');

  const members = [
    member({ number: 1, diff: { added: 1, removed: 0, files: 1 } }),
    member({ number: 2, diff: { added: 0, removed: 0, files: 0 } }),
    member({ role: 'reviewer', diff: { added: 3, removed: 0, files: 1 } }),
  ];

  expect(changedWorkers({ members }).map(({ number }) => number)).toEqual([1]);
});
