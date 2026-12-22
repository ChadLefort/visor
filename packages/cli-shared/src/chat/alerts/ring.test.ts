import { expect, test } from 'bun:test';

import { terminalRing } from './ring';

const heard = () => {
  const written: string[] = [];
  const notified: string[][] = [];

  const ring = terminalRing({
    write: (text) => written.push(text),
    notify: (message, title) => notified.push([title, message]),
  });

  return { ring, written, notified };
};

test('rings the bell and hands the terminal the title and words', () => {
  const { ring, written, notified } = heard();

  ring({ title: 'Fix the login', body: 'Waiting for you' });

  expect(written).toEqual(['\u0007']);
  expect(notified).toEqual([['Fix the login', 'Waiting for you']]);
});

test('keeps control characters in a title from reaching the terminal', () => {
  const { ring, notified } = heard();

  ring({ title: 'Fix\u001B]0;gone\u0007 this\u0007\u009C now', body: '' });

  expect(notified).toHaveLength(1);
  expect(notified.flat().join('')).not.toMatch(/\p{Cc}/u);
});
