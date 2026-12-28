import { expect, it } from 'bun:test';

import {
  ClaudeArtifactSchema,
  claudeArtifactUrl,
  savedArtifact,
  savedArtifactSentence,
  showsClaudeArtifact,
} from './artifacts';

it('reads back the artifact a create_artifact reply says it saved', () => {
  expect(
    savedArtifact(
      `${savedArtifactSentence({ title: 'Review summary', id: 'review-summary', versions: [3, 2, 1] })} The owner can open it from the conversation.`,
    ),
  ).toEqual({ title: 'Review summary', id: 'review-summary', version: 3, inline: false });
  expect(
    savedArtifact(
      JSON.stringify([
        {
          type: 'text',
          text: 'Saved artifact "Vim · modes" (id vim-modes, version 1). The owner can open it.',
        },
      ]),
    ),
  ).toEqual({ title: 'Vim · modes', id: 'vim-modes', version: 1, inline: false });
  expect(
    savedArtifact(
      `${savedArtifactSentence({ title: 'Usage', id: 'usage', versions: [1] }, true)} The owner sees it in the chat.`,
    ),
  ).toEqual({ title: 'Usage', id: 'usage', version: 1, inline: true });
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

it('finds an artifact at either claude.ai address, and nowhere else', () => {
  expect(showsClaudeArtifact('https://claude.ai/artifact/abc_1', 'abc_1')).toBe(true);
  expect(showsClaudeArtifact('https://claude.ai/artifact/abc_1/?v=2', 'abc_1')).toBe(true);
  expect(showsClaudeArtifact('https://claude.ai/code/artifact/abc_1', 'abc_1')).toBe(true);
  expect(showsClaudeArtifact('https://claude.ai/code/artifact/abc_1/#top', 'abc_1')).toBe(true);
  expect(showsClaudeArtifact('https://claude.ai/artifact/other', 'abc_1')).toBe(false);
  expect(showsClaudeArtifact('https://claude.ai/artifact/abc_1/files', 'abc_1')).toBe(false);
  expect(showsClaudeArtifact('https://evil.test/artifact/abc_1', 'abc_1')).toBe(false);
  expect(showsClaudeArtifact('not a url', 'abc_1')).toBe(false);
});
