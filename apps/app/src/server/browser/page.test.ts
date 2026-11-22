import { expect, test } from 'bun:test';

import { webUrl } from './page';
import { BrowserRefusal } from './refusal';

const thrown = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    return error;
  }
};

test('a relayed pane opens only web addresses off this computer', () => {
  for (const address of [
    'file:///etc/hosts',
    'http://127.0.0.1:3141/',
    'http://localhost/',
    'http://[::1]/',
    'http://app.localhost/',
    'http://localhost./',
    'http://127.0.0.2/',
    'http://0.0.0.0/',
    'http://[::ffff:127.0.0.1]/',
  ]) {
    const error = thrown(() => webUrl(address, { relayed: true }));

    expect(error).toBeInstanceOf(BrowserRefusal);
    expect(error).toMatchObject({ refusal: { code: 'refused', reason: 'address' } });
  }

  expect(webUrl('https://example.com/', { relayed: true }).href).toBe('https://example.com/');
});

test('without the relay, local files and loopback still open', () => {
  for (const address of ['file:///etc/hosts', 'http://127.0.0.1:3141/', 'http://app.localhost/'])
    expect(webUrl(address, {}).href).toBe(address);

  expect(() => webUrl('file:///etc/hosts', { sandboxed: true })).toThrow(
    'A sandboxed conversation opens only HTTP(S) addresses.',
  );
});
