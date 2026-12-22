import { describe, expect, test } from 'bun:test';

import { parsePatchFiles } from '@pierre/diffs';
import { formatReview } from '@visor/editor/comments/feedback';
import type { CodeComment } from '@visor/shared/code/comments';
import { commentChipLabel, commentRange, isReviewMessage } from '@visor/shared/code/review';

import { excerptFor } from './review';

const patch = [
  'diff --git a/src/app.ts b/src/app.ts',
  '--- a/src/app.ts',
  '+++ b/src/app.ts',
  '@@ -1,3 +1,3 @@',
  ' const a = 1;',
  '-const b = 2;',
  '+const b = 3;',
  ' const c = 4;',
  '',
].join('\n');

const [file] = parsePatchFiles(patch, { throwOnError: true }).flatMap((item) => item.files);

describe('review comments', () => {
  test('keep a selection on one side and within the line limit', () => {
    expect(commentRange({ side: 'additions', start: 3, end: 1 })).toEqual({
      side: 'new',
      start: 1,
      end: 3,
    });
    expect(commentRange({ side: 'additions', endSide: 'deletions', start: 1, end: 2 })).toBe(
      undefined,
    );
    expect(commentRange({ side: 'deletions', start: 1, end: 200 })).toBe(undefined);
  });

  test('quote the selected code and format one message for Visor', () => {
    if (!file) throw new Error('Missing fixture file.');

    const excerpt = excerptFor(file, 'new', 2, 2);

    expect(excerpt).toBe('const b = 3;\n');
    expect(excerptFor(file, 'new', 40, 41)).toBe(undefined);

    const message = formatReview('Looks close.', [
      {
        id: '1',
        scope: 'working',
        path: 'src/app.ts',

        line: 2,
        endLine: 2,
        text: excerpt ?? '',
        note: 'Use a named constant.',
      },
    ]);

    expect(isReviewMessage(message)).toBe(true);
    expect(message).toContain('### 1. `src/app.ts` new line 2');
    expect(message).toContain('```typescript\nconst b = 3;\n```');
    expect(message).toContain('Use a named constant.');
  });
});

const COMMENT: CodeComment = {
  id: 'one',
  scope: 'working',
  path: 'src/app.ts',

  line: 4,
  endLine: 4,
  text: 'const a = 1;\n',
  note: 'Why one?',
};

test('a chip names where a comment points', () => {
  expect(commentChipLabel(COMMENT)).toBe('src/app.ts:4');
  expect(commentChipLabel({ ...COMMENT, endLine: 6 })).toBe('src/app.ts:4-6');
  expect(commentChipLabel({ ...COMMENT, oldSide: 'working' })).toBe('src/app.ts:4 (old)');
});
