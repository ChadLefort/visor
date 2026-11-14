import { expect, test } from 'bun:test';

import { endpointUrl } from './cdp';

test('Chrome discovery permits only explicit loopback URL hosts', () => {
  for (const host of ['127.0.0.1', 'localhost', '[::1]']) {
    expect(endpointUrl(`http://${host}:9222`).hostname).toBe(host);
  }

  for (const host of [
    '0.0.0.0',
    '[::]',
    '[::ffff:127.0.0.1]',
    '127.0.0.2',
    'localhost.evil',
    'evil.localhost',
  ]) {
    expect(() => endpointUrl(`http://${host}:9222`)).toThrow();
  }
});
