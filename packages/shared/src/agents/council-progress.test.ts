import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { CouncilMemberSchema, CouncilRunSchema, memberLabel, memberTitle } from './council';
import { councilWorking, landedWords, memberMeta, roleLine } from './council-progress';
import fixtures from './council-progress.fixtures.json';

const RoleSchema = CouncilMemberSchema.shape.role;

test.each(fixtures.roleLines)('says how a role is doing: %p', ({ run, role, line }) => {
  expect(roleLine(z.parse(CouncilRunSchema, run), z.parse(RoleSchema, role))).toBe(line);
});

test.each(fixtures.metas)('shows what a member did, or its error', ({ member, now, meta }) => {
  expect(memberMeta(z.parse(CouncilMemberSchema, member), now)).toBe(meta);
});

test.each(fixtures.landed)('says what a council landed', ({ run, branch, words }) => {
  expect(landedWords(z.parse(CouncilRunSchema, run), branch)).toBe(words ?? undefined);
});

test.each(fixtures.titles)('names members by role and number', ({ member, title, label }) => {
  const parsed = z.parse(CouncilMemberSchema, member);

  expect(memberTitle(parsed)).toBe(title);
  expect(memberLabel(parsed)).toBe(label);
});

test('only a council on its way is working', () => {
  expect(councilWorking({ phase: 'decide' })).toBe(true);
  expect(councilWorking({ phase: 'done' })).toBe(false);
});
