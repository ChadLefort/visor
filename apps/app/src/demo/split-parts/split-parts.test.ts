import { expect, test } from 'bun:test';

import { resultsIn, textOf } from '../replies/replies';
import type { Message } from '../replies/replies';
import { splitPartsStory } from './split-parts-story';

const user = (content: string): Message => ({ role: 'user', content, timestamp: 0 });

const answer = (...messages: Message[]) => {
  const owner = messages.filter(({ role }) => role === 'user').map(textOf);
  const story = splitPartsStory('/home/development/test-chambers');

  return JSON.stringify(story.reply({ owner, messages, results: resultsIn(messages) })?.content);
};

test('leaves every other chat to the rest of the script', () => {
  expect(answer(user('Draft a short changelog entry.'))).toBeUndefined();
});
