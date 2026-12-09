import { expect, it } from 'bun:test';

import { designSystem, TOKENS_JSON } from './generate';

it('keeps design-system/tokens.json in step with the code (run bun run design:system)', async () => {
  const file = Bun.file(TOKENS_JSON);

  expect((await file.exists()) ? await file.text() : undefined).toBe(designSystem());
});
