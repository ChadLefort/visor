import { describe, expect, it } from 'bun:test';

import type { GitHubRelease } from '@visor/cli-shared/features/packages/api';
import { buildReleaseMarkdown } from '@visor/cli-shared/views/packages/release-logic';

const makeRelease = (overrides: Partial<GitHubRelease>): GitHubRelease => ({
  name: 'v1.0.0',
  tagName: 'v1.0.0',
  publishedAt: '2026-01-02T00:00:00Z',
  body: 'Notes',
  url: 'https://example.com',
  ...overrides,
});

describe('buildReleaseMarkdown', () => {
  it('returns a fallback when no releases exist', () => {
    expect(buildReleaseMarkdown([])).toBe('No GitHub releases found.');
  });

  it('formats release notes', () => {
    const markdown = buildReleaseMarkdown([
      makeRelease({ name: 'Release 1', body: '  First  ' }),
      makeRelease({ name: 'Release 2', body: '' }),
    ]);

    expect(markdown).toContain('## Release 1');
    expect(markdown).toContain('First');
    expect(markdown).toContain('---');
    expect(markdown).toContain('*(no release notes)*');
  });
});
