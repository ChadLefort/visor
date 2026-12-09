import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import { GIT_ROUTES } from './git';
import fixtures from './git.fixtures.json';

const decodes = (schema: z.ZodMiniType, value: unknown) =>
  z.safeParse(schema, value).error?.message;

// The iPhone app decodes the same answers in its Git tests.
test('the shared Git answers decode', () => {
  expect(
    [
      decodes(GIT_ROUTES.status.answer, fixtures.status),
      decodes(GIT_ROUTES.status.answer, fixtures.stoppedStatus),
      decodes(GIT_ROUTES.file.answer, fixtures.file),
      decodes(GIT_ROUTES.graph.answer, fixtures.graph),
      decodes(GIT_ROUTES.commit.answer, fixtures.commit),
      decodes(GIT_ROUTES.refs.answer, fixtures.refs),
      ...Object.values(fixtures.previews).map((preview) =>
        decodes(GIT_ROUTES.preview.answer, preview),
      ),
      ...Object.values(fixtures.results).map((result) => decodes(GIT_ROUTES.action.answer, result)),
      decodes(GIT_ROUTES.ask.answer, fixtures.ask),
    ].filter(Boolean),
  ).toEqual([]);
});
