import { expect, test } from 'bun:test';

import { appStoreHeaderHtml } from './app-store-header';

test('centers the safe area on Apple coordinates (1402 x 962 at 1921, 660 in 2x output)', () => {
  const words = /\.words \{\s+(left[^}]*)\}/.exec(appStoreHeaderHtml())?.[1] ?? '';

  const at2x = ['left', 'width', 'bottom'].map(
    (property) => Number(new RegExp(`\\b${property}: ([\\d.]+)px;`).exec(words)?.[1]) * 2,
  );

  expect(at2x).toEqual([1921, 1402, 2950 - 660 - 962]);
});
