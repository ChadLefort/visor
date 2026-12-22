import { expect, test } from 'bun:test';

import { eventPrompt } from './event-prompt';
import cases from './event-prompt.fixtures.json';

test.each(cases)('asks about an event with $name', ({ prompt, name: _, ...event }) => {
  expect(eventPrompt(event)).toBe(prompt);
});
