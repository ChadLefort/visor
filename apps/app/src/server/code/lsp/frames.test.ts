import { expect, test } from 'bun:test';

import { createFrameReader, frame } from './frames';

const read = (...chunks: (string | Uint8Array)[]) => {
  const messages: string[] = [];
  const reader = createFrameReader((message) => messages.push(message));

  for (const chunk of chunks) {
    reader(typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk);
  }

  return messages;
};

test('counts bytes, not characters', () => {
  expect(frame('é')).toBe('Content-Length: 2\r\n\r\né');
});

test('reads one message, and several from one chunk', () => {
  expect(read(frame('{"a":1}'))).toEqual(['{"a":1}']);
  expect(read(frame('one') + frame('two'))).toEqual(['one', 'two']);
});

test('waits for a message split across chunks, at any point', () => {
  const whole = frame('{"text":"héllo"}');

  for (let at = 1; at < whole.length; at += 1) {
    expect(read(whole.slice(0, at), whole.slice(at))).toEqual(['{"text":"héllo"}']);
  }
});

test('survives a character split across chunks', () => {
  const bytes = new TextEncoder().encode(frame('é'));

  expect(read(bytes.subarray(0, bytes.length - 1), bytes.subarray(bytes.length - 1))).toEqual([
    'é',
  ]);
});

test('carries on past a header with no length', () => {
  expect(read(`Nope: 1\r\n\r\n${frame('next')}`)).toEqual(['next']);
});

test('stops reading a server that isn’t speaking the protocol, rather than holding all of it', () => {
  const reader = createFrameReader(() => {});
  const chatter = Buffer.alloc(32 * 1024 * 1024, 'x');

  reader(chatter);
  reader(chatter);
  expect(() => reader(chatter)).toThrow('Too much');
});
