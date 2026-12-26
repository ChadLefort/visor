import { expect, test } from 'bun:test';

import { detectPlatform } from './platform';
import type { Platform } from './platform';

test.each<[string, string, Platform]>([
  ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36', '', 'mac'],
  ['Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36', 'Linux', 'deb'],
  ['Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0', '', 'deb'],
  ['Mozilla/5.0 (X11; Fedora; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0', '', 'rpm'],
  ['Mozilla/5.0 (X11; Linux x86_64) Manjaro', '', 'arch'],
  ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', 'Windows', 'windows'],
  ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', '', 'other'],
])('%s on %s gets %s', (userAgent, platform, expected) => {
  expect(detectPlatform(userAgent, platform)).toBe(expected);
});
