import { expect, test } from 'bun:test';

import * as tabCommands from '@visor/editor/tab-commands';

import { PhoneInputs, PhoneMessageSchema } from './phone-protocol';
import fixtures from './phone-protocol.fixtures.json';

// VisorKit's tests decode the same file into the app's own types.
test('the fixture has every message the page posts, in the shape the app reads', () => {
  const types = fixtures.messages.map((message) => PhoneMessageSchema.parse(message).type);

  expect(new Set(types).size).toBe(PhoneMessageSchema.def.options.length);
});

test("the app calls the page's methods with what they check for", () => {
  expect(Object.keys(fixtures.methods).toSorted()).toEqual(Object.keys(PhoneInputs).toSorted());

  for (const [name, input] of Object.entries(fixtures.methods)) {
    const schema = PhoneInputs[name as keyof typeof PhoneInputs];

    expect(() => schema.parse(input), name).not.toThrow();
  }
});

test('every command the phone offers is one the page can run', () => {
  expect(Object.values(tabCommands)).toEqual(expect.arrayContaining(fixtures.commands));
});
