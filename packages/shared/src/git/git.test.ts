import { expect, test } from 'bun:test';

import * as z from 'zod/mini';

import {
  GitActionResultSchema,
  GitAskResultSchema,
  GitCommitSchema,
  GitFileDiffSchema,
  GitGraphPageSchema,
  GitPreviewSchema,
  GitRefsPageSchema,
  GitStatusSchema,
} from './git';
import fixtures from './git.fixtures.json';

const decodes = (schema: z.ZodMiniType, value: unknown) =>
  z.safeParse(schema, value).error?.message;

// The iPhone app decodes the same answers in its Git tests.
test('the shared Git answers decode', () => {
  expect(
    [
      decodes(GitStatusSchema, fixtures.status),
      decodes(GitStatusSchema, fixtures.stoppedStatus),
      decodes(GitFileDiffSchema, fixtures.file),
      decodes(GitGraphPageSchema, fixtures.graph),
      decodes(GitCommitSchema, fixtures.commit),
      decodes(GitRefsPageSchema, fixtures.refs),
      ...Object.values(fixtures.previews).map((preview) => decodes(GitPreviewSchema, preview)),
      ...Object.values(fixtures.results).map((result) => decodes(GitActionResultSchema, result)),
      decodes(GitAskResultSchema, fixtures.ask),
    ].filter(Boolean),
  ).toEqual([]);
});
