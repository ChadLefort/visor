import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { CouncilSchema, memberLabel, memberTitle } from './council';
import {
  changedWorkers,
  councilRoles,
  councilWorking,
  landedWords,
  memberMeta,
  roleLine,
} from './council-progress';
import fixtures from './council-progress.fixtures.json';

const parsedRun = (run: unknown) => {
  const [parsed] = z.parse(CouncilSchema, { runs: [run] }).runs;

  if (!parsed) throw new Error('No council run.');

  return parsed;
};

const RUN = {
  id: 'run-1',
  council: 'co-review',
  request: 'Review the branch',
  mode: 'changes',
  phase: 'workers',
  reviews: [],
  startedAt: 0,
};

const parsedMember = (member: unknown) => {
  const [parsed] = parsedRun({ ...RUN, members: [member] }).members;

  if (!parsed) throw new Error('No council member.');

  return parsed;
};

const parsedRole = (role: string) =>
  parsedMember({ role, number: 1, slot: 'w1', state: 'waiting' }).role;

test.each(fixtures.roleLines)('says how a role is doing: %p', ({ run, role, line }) => {
  expect(roleLine(parsedRun(run), parsedRole(role))).toBe(line);
});

test.each(fixtures.roles)('leaves Apply out once no agent will apply: %p', ({ run, roles }) => {
  expect(councilRoles(parsedRun(run))).toEqual(roles.map(parsedRole));
});

test.each(fixtures.metas)('shows what a member did, or its error', ({ member, now, meta }) => {
  expect(memberMeta(parsedMember(member), now)).toBe(meta);
});

test.each(fixtures.landed)('says what a council landed', ({ run, branch, words }) => {
  expect(landedWords(parsedRun(run), branch)).toBe(words ?? undefined);
});

test.each(fixtures.titles)('names members by role and number', ({ member, title, label }) => {
  const parsed = parsedMember(member);

  expect(memberTitle(parsed)).toBe(title);
  expect(memberLabel(parsed)).toBe(label);
});

test('offers only workers that changed something', () => {
  const waiting = { slot: 'w1', state: 'waiting' };

  const members = [
    { ...waiting, role: 'worker', number: 1, diff: { added: 1, removed: 0, files: 1 } },
    { ...waiting, role: 'worker', number: 2, diff: { added: 0, removed: 0, files: 0 } },
    { ...waiting, role: 'reviewer', number: 1, diff: { added: 3, removed: 0, files: 1 } },
  ].map(parsedMember);

  expect(changedWorkers({ members }).map(({ number }) => number)).toEqual([1]);
});

test('only a council on its way is working', () => {
  expect(councilWorking({ phase: 'decide' })).toBe(true);
  expect(councilWorking({ phase: 'done' })).toBe(false);
});
