import { expect, test } from 'bun:test';

import { PickerResultSchema } from './picker-result';

test('picker results enforce limits and exclude framework source information', () => {
  const result = {
    viewport: { width: 800, height: 600, scrollX: 0, scrollY: 0 },
    box: { x: 0, y: 0, width: 10, height: 10 },
    element: { selector: 'div', html: '<div></div>', text: '', styles: {} },
  };

  const message = { action: 'pick-result', nonce: crypto.randomUUID(), result };

  expect(PickerResultSchema.safeParse(message).success).toBe(true);

  for (const element of [
    { ...result.element, html: 'x'.repeat(1501) },
    { ...result.element, text: 'x'.repeat(201) },
    { ...result.element, selector: 'x'.repeat(2001) },
    { ...result.element, styles: { color: 'x'.repeat(257) } },
    {
      ...result.element,
      styles: Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`prop${i}`, 'x'])),
    },
    { ...result.element, source: { framework: 'React', components: ['Private'] } },
  ]) {
    expect(
      PickerResultSchema.safeParse({ ...message, result: { ...result, element } }).success,
    ).toBe(false);
  }
});
