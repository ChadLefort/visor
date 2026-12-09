import { expect, test } from 'bun:test';

import { APP_STORE_HEADER, appStoreHeaderHtml } from './app-store-header';

test('renders at Apple Universal Creative Asset dimensions (5244 x 2950 at 2x)', () => {
  expect([APP_STORE_HEADER.width * 2, APP_STORE_HEADER.height * 2]).toEqual([5244, 2950]);
});

test('centers the safe area on Apple coordinates (1402 x 962 at 1921, 660 in 2x output)', () => {
  const safe = /\.safe \{([^}]*)\}/.exec(appStoreHeaderHtml())?.[1] ?? '';

  const at2x = ['left', 'top', 'width', 'height'].map(
    (property) => Number(new RegExp(`\\b${property}: ([\\d.]+)px;`).exec(safe)?.[1]) * 2,
  );

  expect(at2x).toEqual([1921, 660, 1402, 962]);
});
