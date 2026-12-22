import { expect, test } from 'bun:test';

import { continueLine } from './continue-line';

const next = (text: string) => continueLine(text, text.length)?.content;

test('carries a list or a quote onto the next line', () => {
  expect(next('- milk')).toBe('- milk\n- ');
  expect(next('see:\n  9. nine')).toBe('see:\n  9. nine\n  10. ');
  expect(next('- [x] done')).toBe('- [x] done\n- [ ] ');
  expect(next('> said')).toBe('> said\n> ');
  expect(continueLine('- milk, eggs', 6)?.content).toBe('- milk\n- , eggs');
});

test('ends the list on an empty item, and leaves other lines alone', () => {
  expect(next('- milk\n- ')).toBe('- milk\n');
  expect(next('milk')).toBeUndefined();
  expect(next('-milk')).toBeUndefined();
  expect(next('```sh\n- not a list')).toBeUndefined();
});
