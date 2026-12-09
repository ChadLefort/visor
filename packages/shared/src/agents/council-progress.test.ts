import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { CouncilSchema, memberLabel, memberTitle } from './council';
import { councilWorking, landedWords, memberMeta, roleLine } from './council-progress';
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

test('only a council on its way is working', () => {
  expect(councilWorking({ phase: 'decide' })).toBe(true);
  expect(councilWorking({ phase: 'done' })).toBe(false);
});
