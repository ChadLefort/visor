import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parseAppManifest } from '@visor/shared/build/app-manifest';

import { bundleAppManifest } from './app-manifest';

test('a release keeps its own visor and writes a manifest the app reads', async () => {
  const app = await mkdtemp(join(tmpdir(), 'visor-app-manifest-'));

  try {
    await mkdir(join(app, 'bin'));

    for (const tool of ['agent-desktop', 'visor']) {
      await Bun.write(join(app, 'bin', tool), tool);
    }

    await bundleAppManifest(app, { providers: ['claude-code', 'openai-codex'] });
    expect((await readdir(join(app, 'bin'))).sort()).toEqual(['agent-desktop', 'visor']);
    expect(parseAppManifest(await Bun.file(join(app, 'app.json')).json())).toEqual({
      providers: ['claude-code', 'openai-codex'],
    });
  } finally {
    await rm(app, { recursive: true, force: true });
  }
});
