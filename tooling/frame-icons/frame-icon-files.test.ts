import { expect, test } from 'bun:test';
import { join } from 'node:path';

import { ROOT } from '../repo';
import { frameIconFiles } from './frame-icon-files';

test("the frame's icon files are what tooling/frame-icons.ts makes from lucide-react", async () => {
  for (const [path, text] of Object.entries(await frameIconFiles())) {
    expect({ path, text: await Bun.file(join(ROOT, path)).text() }).toEqual({ path, text });
  }
});
