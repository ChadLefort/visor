import { expect, test } from 'bun:test';

import { settingsFileProblem } from './settings-file';
import cases from './settings-file.fixtures.json';

test.each(cases)('says what stops a settings file from reading: $name', ({ file, problem }) => {
  expect(settingsFileProblem(file) ?? null).toBe(problem);
});
