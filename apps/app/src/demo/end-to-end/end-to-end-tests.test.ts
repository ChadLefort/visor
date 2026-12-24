import { expect, test } from 'bun:test';

import { END_TO_END_STORY } from './end-to-end-tests';

const answer = (...owner: string[]) => {
  const reply = END_TO_END_STORY.reply({ owner, messages: [], results: 0 });

  return reply && JSON.stringify(reply.content);
};

const ASKED = '@mac-mini run my end-to-end tests';

test('says who runs the tests, then adds nothing to the answer', () => {
  expect(answer(ASKED)).toContain('mac-mini is running them.');
  expect(answer(ASKED, 'Reports below. Otherwise call nothing_to_add.')).toContain(
    '"name":"nothing_to_add"',
  );
});

test('leaves other chats and later questions to the rest of the script', () => {
  expect(answer('Run the migration audit')).toBeUndefined();
  expect(answer(ASKED, 'And the unit tests?')).toBeUndefined();
});
