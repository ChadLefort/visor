import { expect, it } from 'bun:test';

import { SAVED_IMAGE, savedImageSentence } from './saved-image';

it('reads the saved path back out of what the tool says', () => {
  const said = `${savedImageSentence('/home/owner/images/cake.v2.png')} The owner already sees it.`;

  expect(SAVED_IMAGE.exec(said)?.[1]).toBe('/home/owner/images/cake.v2.png');
});
