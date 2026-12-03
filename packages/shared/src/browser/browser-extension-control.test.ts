import { expect, test } from 'bun:test';

import { ExtensionControlOutputSchema } from './browser-extension-control';

const image = (data: string) => ({ type: 'image', mimeType: 'image/png', data });

test('image wire validation bounds large base64 and rejects misplaced or incomplete padding', () => {
  const prefix = 'iVBORw0KGgoA';

  expect(
    ExtensionControlOutputSchema.safeParse(image(prefix + 'A'.repeat(2_000_000 - prefix.length)))
      .success,
  ).toBe(true);
  expect(
    ExtensionControlOutputSchema.safeParse(image(prefix + 'A'.repeat(8_000_000))).success,
  ).toBe(false);

  for (const suffix of ['AAAA', 'AAA=', 'AA==']) {
    expect(
      ExtensionControlOutputSchema.safeParse(image(prefix + 'A'.repeat(20) + suffix)).success,
    ).toBe(true);
  }

  for (const suffix of ['A', 'A===', '=AAA', 'A=AA', 'AA?A', 'AA\nA']) {
    expect(
      ExtensionControlOutputSchema.safeParse(image(prefix + 'A'.repeat(20) + suffix)).success,
    ).toBe(false);
  }
});
