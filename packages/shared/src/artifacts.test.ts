import { expect, it } from 'bun:test';

import { savedArtifact, savedArtifactSentence } from './artifacts';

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
