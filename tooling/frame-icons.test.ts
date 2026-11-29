import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { frameIconFiles } from './frame-icons';

const root = join(import.meta.dir, '..');

test("the frame's icon files are what tooling/frame-icons.ts makes from lucide-react", async () => {
  for (const [path, text] of Object.entries(await frameIconFiles())) {
    expect({ path, text: await Bun.file(join(root, path)).text() }).toEqual({ path, text });
  }
});
