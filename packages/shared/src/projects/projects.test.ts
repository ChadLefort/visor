import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { ProjectNameSchema } from './projects';

const isProjectName = (value: unknown) => z.validate(ProjectNameSchema, value);

test('project names reject ASCII controls while retaining printable Unicode', () => {
  expect(isProjectName(' Website ')).toBe(true);
  expect(isProjectName('サイト 🌐')).toBe(true);

  for (const code of [0, 9, 10, 13, 31, 127]) {
    expect(isProjectName(`Site${String.fromCharCode(code)}name`)).toBe(false);
  }

  expect(isProjectName(`Site${String.fromCharCode(128)}name`)).toBe(true);
  expect(isProjectName('   ')).toBe(false);
  expect(isProjectName('a'.repeat(101))).toBe(false);
  expect(isProjectName(null)).toBe(false);
});
