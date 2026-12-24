import { expect, it } from 'bun:test';

import { quickly } from '../time/quickly.fixture';
import { parseVoiceMessage, voiceMessage } from './speech';

const CLIP = '0123456789abcdef0123456789abcdef';

it('reads the words and clip back out of a voice message', () => {
  expect(parseVoiceMessage(`${voiceMessage('I ran the numbers.', CLIP)}\n`)).toEqual({
    clip: CLIP,
    words: 'I ran the numbers.',
  });
});

it('reads a message that only quotes a clip as text, however much space is in it', () => {
  const gap = ' '.repeat(75_000);

  expect(parseVoiceMessage(`${voiceMessage('Before', CLIP)} after`)).toBeUndefined();
  expect(quickly(() => parseVoiceMessage(`Before${gap}after`))).toBeUndefined();
});
