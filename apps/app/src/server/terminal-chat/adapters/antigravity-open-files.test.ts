import { describe, expect, test } from 'bun:test';

import { parseAntigravityOpenFiles } from './antigravity-open-files';

describe('parseAntigravityOpenFiles', () => {
  const root = '/Users/owner/.gemini/antigravity-cli';

  test('prefers the single presence lock over open subagent database and brain handles', () => {
    const output = [
      'p70927',
      `n${root}/presence/parent-id.lock`,
      `n${root}/conversations/parent-id.db`,
      `n${root}/conversations/subagent-id.db-wal`,
      `n${root}/brain/parent-id`,
      `n${root}/brain/subagent-id/.system_generated`,
    ].join('\n');

    expect(parseAntigravityOpenFiles(output, root)).toBe('parent-id');
  });

  test('falls back to a unique conversation database or brain directory when no presence lock is listed', () => {
    const dbOnly = [
      'p68947',
      'nno more information',
      `n${root}/conversations/conv-1.db`,
      `n${root}/conversations/conv-1.db-shm`,
      `n${root}/conversation_summaries.db`,
    ].join('\n');

    const brainOnly = [
      'p70927',
      'nno more information',
      `n${root}/brain/conv-2`,
      `n${root}/brain/conv-2/.user_uploaded/img.jpg`,
      `n${root}/brain/.DS_Store`,
    ].join('\n');

    expect(parseAntigravityOpenFiles(dbOnly, root)).toBe('conv-1');
    expect(parseAntigravityOpenFiles(brainOnly, root)).toBe('conv-2');
  });

  test('returns null for a fresh process with no open conversation, and undefined when incomplete or ambiguous', () => {
    const fresh = [
      'p2606',
      `n${root}`,
      `n${root}/conversation_summaries.db`,
      `n${root}/presence`,
      `n${root}/conversations`,
      `n${root}/brain`,
    ].join('\n');

    const masked = ['p2606', 'nno more information', `n${root}/brain`].join('\n');

    const switching = [
      'p70927',
      `n${root}/presence/old-id.lock`,
      `n${root}/presence/new-id.lock`,
    ].join('\n');

    const unrelated = ['p999', 'n/Users/owner/project/file.ts'].join('\n');

    expect(parseAntigravityOpenFiles(fresh, root)).toBeNull();
    expect(parseAntigravityOpenFiles(masked, root)).toBeUndefined();
    expect(parseAntigravityOpenFiles(switching, root)).toBeUndefined();
    expect(parseAntigravityOpenFiles(unrelated, root)).toBeUndefined();
  });
});
