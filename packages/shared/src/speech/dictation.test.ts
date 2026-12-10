import { expect, test } from 'bun:test';

import {
  cleanTranscript,
  dictatedInto,
  DictationModelIdSchema,
  pushLevel,
  resolveDictationModel,
} from './dictation';
import fixtures from './dictation.fixtures.json';

test.each(fixtures.joins)(
  'dictated words join what was typed $name',
  ({ typed, heard, joined }) => {
    expect(dictatedInto(typed, heard)).toBe(joined);
  },
);

test.each(fixtures.resolves)('dictation uses $name', ({ preferred, installed, model }) => {
  const ids = installed.map((id) => DictationModelIdSchema.parse(id));

  const resolved = resolveDictationModel(DictationModelIdSchema.parse(preferred), ids);

  expect<string | null>(resolved?.id ?? null).toBe(model);
});

test("the mic's newest level pushes out the oldest, never below the floor", () => {
  expect(pushLevel([0.1, 0.2, 0.3], 0.9)).toEqual([0.2, 0.3, 0.9]);
  expect(pushLevel([0.1], 0)).toEqual([0.08]);
});

test.each(fixtures.cleans)("Whisper's transcript drops $name", ({ raw, clean }) => {
  expect(cleanTranscript(raw)).toBe(clean);
});
