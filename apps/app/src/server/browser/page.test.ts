import { expect, test } from 'bun:test';

import { webUrl } from './page';

test('local files and loopback open, but a sandboxed conversation gets no files', async () => {
  for (const address of ['file:///etc/hosts', 'http://127.0.0.1:3141/', 'http://app.localhost/']) {
    expect((await webUrl(address, {})).href).toBe(address);
  }

  await expect(webUrl('file:///etc/hosts', { sandboxed: true })).rejects.toThrow(
    'A sandboxed conversation opens only HTTP(S) addresses.',
  );
});
