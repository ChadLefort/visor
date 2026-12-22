import { expect, it } from 'bun:test';

import { itemChoice, linkGroups } from './link-groups';
import fixtures from './link-picker.fixtures.json';
import { linkedId, linkPrompt, linkTitle } from './offer';

// The iPhone app's picker reads the same cases (`LinkPickerTests.swift`).
it.each(fixtures.cases)('$name', ({ offer, query, found, title, prompt, groups }) => {
  const listed = linkGroups(offer, query, found).map(({ name, items }) => ({
    name,
    ids: items.map((item) => linkedId(itemChoice(item))),
  }));

  expect(listed).toEqual(groups);
  expect(linkTitle(offer)).toBe(title);
  expect(linkPrompt(offer)).toBe(prompt);
});
