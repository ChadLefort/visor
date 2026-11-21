import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parseAppManifest } from '@visor/shared/app-manifest';

import { bundleAppManifest } from './app-manifest';
import { stageRelease } from './stage-manifest';

test('a release keeps its own visor and writes a manifest the app reads', async () => {
  const app = await mkdtemp(join(tmpdir(), 'visor-app-manifest-'));

  try {
    const release = stageRelease();

    await mkdir(join(app, 'bin'));

    for (const tool of ['agent-desktop', 'visor']) {
      await Bun.write(join(app, 'bin', tool), tool);
    }

    await bundleAppManifest(app, release.manifest);
    expect((await readdir(join(app, 'bin'))).sort()).toEqual(['agent-desktop', 'visor']);
    // Every release ships visor, so setup offers the skill that shows agents how to run it.
    expect(release.skills).toContain('visor-cli');
    expect(parseAppManifest(await Bun.file(join(app, 'app.json')).json())).toEqual({
      providers: [
        'claude-code',
        'anthropic',
        'openai',
        'openai-codex',
        'codex-images',
        'github-copilot',
      ],
    });
  } finally {
    await rm(app, { recursive: true, force: true });
  }
});
