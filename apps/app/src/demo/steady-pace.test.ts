import { expect, it } from 'bun:test';

import {
  createFauxCore,
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux';
import { normalizeContext } from '@earendil-works/pi-ai/utils/transcript';

import { steady } from './steady-pace';

const SAID = 'Opening the board to see it.';

const answer = (signal?: AbortSignal) => {
  const faux = createFauxCore({});
  const [model] = faux.models;

  if (!model) throw new Error('The faux provider has no model.');

  faux.setResponses([
    fauxAssistantMessage([fauxText(SAID), fauxToolCall('screen', { action: 'open' })], {
      stopReason: 'toolUse',
    }),
  ]);

  return steady(faux.stream(model, normalizeContext({ messages: [] })), 1000, signal);
};

it('writes the words bit by bit, lets them stand, then calls the tool', async () => {
  const words: string[] = [];
  let ended = 0;
  let called = 0;

  for await (const event of answer()) {
    if (event.type === 'text_delta') words.push(event.delta);

    if (event.type === 'text_end') ended = performance.now();

    if (event.type === 'toolcall_start') called = performance.now();

    if (event.type === 'done') {
      expect(event.message.content.map(({ type }) => type)).toEqual(['text', 'toolCall']);
    }
  }

  expect(words.length).toBeGreaterThan(1);
  expect(words.join('')).toBe(SAID);
  expect(called - ended).toBeGreaterThan(400);
});

it('stops before the tool when it is stopped', async () => {
  const types: string[] = [];

  for await (const event of answer(AbortSignal.abort())) types.push(event.type);

  expect(types).not.toContain('toolcall_start');
  expect(types.at(-1)).toBe('error');
});
