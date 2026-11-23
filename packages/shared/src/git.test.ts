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

test('the fixtures cover what the clients draw: an operation, folded lanes, and every outcome', () => {
  expect(fixtures.stoppedStatus.operation?.conflicts.length).toBeGreaterThan(0);
  expect(fixtures.graph.overflow).not.toBeNull();
  expect(fixtures.previews.rebase.conflicts?.length).toBeGreaterThan(0);
  expect(fixtures.previews.deleteBranch.lost.length).toBeGreaterThan(0);
  expect(fixtures.previews.pull.alternatives.length).toBe(2);
  expect(
    Object.values(fixtures.results)
      .map((result) => result.outcome)
      .toSorted(),
  ).toEqual(['done', 'failed', 'refused', 'stopped']);
});
