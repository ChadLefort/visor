import { expect, test } from 'bun:test';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createDesktopIcon } from './icon';

// iconutil is the native macOS tool that packs the iconset into the app's icon.
test.skipIf(process.platform !== 'darwin')(
  'draws the mascot into every app icon size, which iconutil packs into an icns',
  async () => {
    const project = await mkdtemp(join(tmpdir(), 'visor-icon-test-'));

    try {
      const env = { HOME: project, PATH: '/usr/bin:/bin', TMPDIR: project };
      const iconset = await createDesktopIcon(project);

      expect(await readdir(iconset)).toHaveLength(10);

      for (const size of [16, 32, 128, 256, 512]) {
        for (const scale of [1, 2]) {
          const image = await readFile(
            join(iconset, `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`),
          );

          expect(image.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
          expect(image.readUInt32BE(16)).toBe(size * scale);
          expect(image.readUInt32BE(20)).toBe(size * scale);
        }
      }

      const output = join(project, 'Visor.icns');

      const converter = Bun.spawn(['/usr/bin/iconutil', '-c', 'icns', '-o', output, iconset], {
        env,
        stdout: 'ignore',
        stderr: 'pipe',
      });

      expect(await converter.exited).toBe(0);

      const icon = await readFile(output);

      expect(icon.subarray(0, 4).toString()).toBe('icns');
      expect(icon.readUInt32BE(4)).toBe(icon.length);
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  },
);
