import { describe, expect, it } from 'bun:test';

import { getGithubLogError } from '@visor/cli-shared/views/github/log-viewer/error';

describe('getGithubLogError', () => {
  it('prefers thrown errors', () => {
    expect(getGithubLogError({ error: new Error('boom'), data: { ok: false, error: 'api' } })).toBe(
      'boom',
    );
  });

  it('returns api errors and fallback text', () => {
    expect(getGithubLogError({ error: undefined, data: { ok: false, error: 'api' } })).toBe('api');
    expect(getGithubLogError({ error: undefined, data: null })).toBe('Unknown error');
  });
});
