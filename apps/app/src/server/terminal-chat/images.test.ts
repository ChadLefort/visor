import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Message } from '@visor/shared/chats/transcript';

import { createLocalImageLoader } from './images';

describe('createLocalImageLoader', () => {
  test('attaches images inside the adapter root and rejects outside symlinks', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'visor-tc-img-'));
    const root = join(dir, 'brain');
    const uploads = join(root, 'conv-1', '.user_uploaded');

    try {
      await mkdir(uploads, { recursive: true });

      const validImg = join(uploads, 'shot.png');
      const outsideImg = join(dir, 'secret.png');
      const linkedImg = join(uploads, 'linked.png');

      await writeFile(validImg, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      await writeFile(outsideImg, Buffer.from([137, 80, 78, 71]));
      await symlink(outsideImg, linkedImg);

      const loader = createLocalImageLoader();
      const messages: Message[] = [{ id: 'm1', role: 'user', text: 'Look at this' }];

      const attached = await loader.attach(root, messages, [
        { messageId: 'm1', uri: validImg, mimeType: 'image/png' },
        { messageId: 'm1', uri: linkedImg, mimeType: 'image/png' },
        { messageId: 'm1', uri: outsideImg, mimeType: 'image/png' },
      ]);

      expect(attached[0]?.images).toEqual([
        {
          mimeType: 'image/png',
          data: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString('base64'),
        },
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
