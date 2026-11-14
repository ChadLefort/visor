import { expect, it } from 'bun:test';
import { join } from 'node:path';

import { DESIGN_SYSTEM, designSystem } from './generate';

const generated = designSystem();

it('keeps design-system/ in step with the code (run bun run design:system)', async () => {
  for (const [path, text] of generated) {
    const file = Bun.file(join(DESIGN_SYSTEM, path));

    expect({ path, text: (await file.exists()) ? await file.text() : undefined }).toEqual({
      path,
      text,
    });
  }
});
