import { expect, test } from 'bun:test';

import { parseAppManifest } from './app-manifest';

test("reads an app.json's providers, and nothing that isn't one", () => {
  expect(parseAppManifest({ providers: ['anthropic', 'github-copilot'] })).toEqual({
    providers: ['anthropic', 'github-copilot'],
  });

  // No providers means every one setup offers.
  expect(parseAppManifest({})).toEqual({});
  expect(parseAppManifest({ providers: ['../evil'] })).toBeUndefined();
  expect(parseAppManifest('visor')).toBeUndefined();
});
