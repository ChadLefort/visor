import { expect, test } from 'bun:test';

import { githubImageUrl } from './github-images';
import cases from './github-images.fixtures.json';

// The iPhone app's `ImagePolicy` runs the same cases.
test('recognizes current and legacy GitHub attachments and its signed image proxy', () => {
  for (const { source, expected } of cases.allowed) expect(githubImageUrl(source)).toBe(expected);
});

test('rejects non-attachment addresses, credentials, misleading hosts and unsafe schemes', () => {
  for (const source of cases.refused) expect(githubImageUrl(source)).toBeUndefined();
});

test('rejects an address too long to be an image', () => {
  const [{ source }] = cases.allowed;

  expect(githubImageUrl(`${source}?${'a'.repeat(8192)}`)).toBeUndefined();
});
