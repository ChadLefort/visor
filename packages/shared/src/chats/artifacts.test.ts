import { expect, it } from 'bun:test';

import {
  ClaudeArtifactSchema,
  claudeArtifactUrl,
  savedArtifact,
  savedArtifactSentence,
} from './artifacts';

it('reads back the artifact a create_artifact reply says it saved', () => {
  expect(
    savedArtifact(
      `${savedArtifactSentence({ title: 'Review summary', id: 'review-summary', versions: [3, 2, 1] })} The owner can open it from the conversation.`,
    ),
  ).toEqual({ title: 'Review summary', id: 'review-summary', version: 3 });
  expect(
    savedArtifact(
      JSON.stringify([
        {
          type: 'text',
          text: 'Saved artifact "Vim · modes" (id vim-modes, version 1). The owner can open it.',
        },
      ]),
    ),
  ).toEqual({ title: 'Vim · modes', id: 'vim-modes', version: 1 });
  expect(savedArtifact('Keep an artifact under 1 MB.')).toBeUndefined();
});

it('validates canonical claude.ai artifact links', () => {
  const id = 'Pegyn9nkfvQ1RM5TEmgawf';
  const url = claudeArtifactUrl(id);

  expect(ClaudeArtifactSchema.parse({ id, title: 'Design canvas', url })).toEqual({
    id,
    title: 'Design canvas',
    url: 'https://claude.ai/artifact/Pegyn9nkfvQ1RM5TEmgawf',
  });

  const codeUrl = claudeArtifactUrl(id, 'code');

  expect(ClaudeArtifactSchema.parse({ id, title: 'Code canvas', url: codeUrl })).toEqual({
    id,
    title: 'Code canvas',
    url: 'https://claude.ai/code/artifact/Pegyn9nkfvQ1RM5TEmgawf',
  });
  expect(
    ClaudeArtifactSchema.safeParse({
      id,
      title: 'Mismatch',
      url: 'https://claude.ai/artifact/other',
    }).success,
  ).toBe(false);
  expect(
    ClaudeArtifactSchema.safeParse({ id, title: 'Evil', url: `https://evil.test/artifact/${id}` })
      .success,
  ).toBe(false);
});
