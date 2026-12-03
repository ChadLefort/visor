import { cp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { DESKTOP_RUNTIME } from '@visor/shared/build/desktop-runtime';

import { FRAME_PAGE_ROOT } from '~/server/frame/page-root';

// A checkout's backend serves the wall frame's page from its own build, where the desktop app keeps
// it in its resources, so the app's build copies the frame's build in beside the client.
const app = resolve(import.meta.dir, '../..');
const target = join(app, 'dist', DESKTOP_RUNTIME.frame);

await rm(target, { recursive: true, force: true });

if (await Bun.file(join(FRAME_PAGE_ROOT, 'index.html')).exists()) {
  await cp(FRAME_PAGE_ROOT, target, { recursive: true });
} else {
  console.log('No frame page in this build: run `bun run frame:build` first to serve /frame/.');
}
