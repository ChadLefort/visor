import { chmod, cp, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { layOutBackendPayload } from './backend-payload';
import { describeRuntime } from './runtime-integrity';
import { STAGED } from './stage-layout';

type Files = Record<string, string | Uint8Array>;

const APP_FILES: Files = {
  'server/visor-backend.aot': 'backend',
  'server/backend-cli.js': 'cli',
  'client/index.html': 'client',
  'frame/index.html': 'frame',
  'bin/agent-desktop': 'agent-desktop',
  'visor-cli/visor': 'visor',
  'licenses/THIRD-PARTY-NOTICES.md': 'notices',
  'node_modules/zod/package.json': '{}',
  'package.json': '{"private":true,"type":"module"}',
};

const VERSION = { version: '0.2.0', commit: 'abc123def' };

const writeFiles = async (root: string, files: Files) => {
  for (const [path, contents] of Object.entries(files)) {
    const target = join(root, path);

    await mkdir(dirname(target), { recursive: true });
    await Bun.write(target, contents);
  }
};

export const laidOutPayload = async (root: string) => {
  const project = join(root, 'project');
  const payload = join(root, 'payload');
  const bun = Buffer.from('bun');

  await writeFiles(join(project, dirname(STAGED.server)), APP_FILES);

  for (const source of ['launcher.c', 'background.c', 'backend-keeper.h']) {
    await cp(join(import.meta.dir, source), join(project, 'desktop', source), { recursive: true });
  }

  await layOutBackendPayload(project, payload, {
    bun,
    runtime: describeRuntime(bun),
    version: VERSION,
  });

  return { payload, appFiles: Object.keys(APP_FILES) };
};

export const payloadFixture = async (payload: string, programs: Files = {}) => {
  const all: Files = { bun: 'bun', launcher: 'launcher', Visor: 'login item', ...programs };
  const { bun } = all;

  await writeFiles(join(payload, 'MacOS'), all);
  await writeFiles(join(payload, 'Resources/app'), APP_FILES);
  await writeFiles(join(payload, 'Resources'), {
    'build.json': JSON.stringify({
      visorBuild: VERSION,
      visorRuntime: describeRuntime(typeof bun === 'string' ? Buffer.from(bun) : bun),
    }),
  });

  for (const name of Object.keys(all)) await chmod(join(payload, 'MacOS', name), 0o755);

  return payload;
};
