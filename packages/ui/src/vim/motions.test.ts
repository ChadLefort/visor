import { expect, test } from 'bun:test';

import fixtures from '@visor/shared/vim/prompt-vim.fixtures.json';
import * as z from 'zod/mini';

import { createMotionReader } from './motions';

const StepSchema = z.object({
  key: z.optional(z.string()),
  ctrl: z.optional(z.boolean()),
  meta: z.optional(z.boolean()),
  shift: z.optional(z.boolean()),
  at: z.optional(z.number()),
  read: z.optional(z.unknown()),
});

const CaseSchema = z.object({ name: z.string(), steps: z.array(StepSchema) });

test.each(z.array(CaseSchema).parse(fixtures.motions))('$name', ({ steps }) => {
  const read = createMotionReader();
  const reads: unknown[] = [];
  const expected: unknown[] = [];

  for (const { key, ctrl = false, meta = false, shift = false, at = 0, ...step } of steps) {
    if (key === undefined) {
      read.reset();
      continue;
    }

    reads.push(
      read({
        key,
        code: '',
        ctrlKey: ctrl,
        metaKey: meta,
        altKey: false,
        shiftKey: shift,
        timeStamp: at,
      }) ?? null,
    );
    expected.push(step.read);
  }

  expect(reads).toEqual(expected);
});
