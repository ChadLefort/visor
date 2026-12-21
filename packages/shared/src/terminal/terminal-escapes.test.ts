import { expect, it } from 'bun:test';

import { withoutTerminalEscapes } from './terminal-escapes';
import fixtures from './terminal-escapes.fixtures.json';

it.each(fixtures.cases)('reads terminal output without its escapes: $name', ({ text, plain }) => {
  expect(withoutTerminalEscapes(text)).toBe(plain);
});
