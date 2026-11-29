import { expect, test } from 'bun:test';

import { webUrl } from './page';
import { BrowserRefusal } from './refusal';

const resolve = async (hostname: string) =>
  hostname === 'rebound.example' ? ['127.0.0.1'] : ['93.184.216.34'];

test('a relayed pane opens only web addresses off this computer', async () => {
  // Every spelling of this computer is local-address.test.ts's to cover.
  for (const address of [
    'file:///etc/hosts',
    'http://127.0.0.1:3141/',
    'http://[::1]/',
    'http://rebound.example:5173/',
  ]) {
    const error = await webUrl(address, { relayed: true, resolve }).catch(
      (error: unknown) => error,
    );

    expect(error).toBeInstanceOf(BrowserRefusal);
    expect(error).toMatchObject({ refusal: { code: 'refused', reason: 'address' } });
  }

  expect((await webUrl('https://example.com/', { relayed: true, resolve })).href).toBe(
    'https://example.com/',
  );
});

test('without the relay, local files and loopback still open', async () => {
  for (const address of ['file:///etc/hosts', 'http://127.0.0.1:3141/', 'http://app.localhost/']) {
    expect((await webUrl(address, {})).href).toBe(address);
  }

  await expect(webUrl('file:///etc/hosts', { sandboxed: true })).rejects.toThrow(
    'A sandboxed conversation opens only HTTP(S) addresses.',
  );
});
