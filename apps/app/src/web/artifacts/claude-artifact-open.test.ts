import { expect, test } from 'bun:test';

import { sameClaudeArtifactTab } from './claude-artifact-open';

test('matches both /artifact and /code/artifact tabs on claude.ai for the same id', () => {
  expect(sameClaudeArtifactTab('https://claude.ai/artifact/abc_1', 'abc_1')).toBe(true);
  expect(sameClaudeArtifactTab('https://claude.ai/artifact/abc_1/?v=2', 'abc_1')).toBe(true);
  expect(sameClaudeArtifactTab('https://claude.ai/code/artifact/abc_1', 'abc_1')).toBe(true);
  expect(sameClaudeArtifactTab('https://claude.ai/code/artifact/abc_1/#top', 'abc_1')).toBe(true);
  expect(sameClaudeArtifactTab('https://claude.ai/artifact/other', 'abc_1')).toBe(false);
  expect(sameClaudeArtifactTab('https://claude.ai/artifact/abc_1/files', 'abc_1')).toBe(false);
  expect(sameClaudeArtifactTab('https://evil.test/artifact/abc_1', 'abc_1')).toBe(false);
  expect(sameClaudeArtifactTab('not a url', 'abc_1')).toBe(false);
});
