import { expect, test } from 'bun:test';

import type { ModelOption, ThinkingLevel } from './model-options';
import { settingsForModel } from './model-settings';
import cases from './model-settings.fixtures.json';

test.each(cases)('$name', ({ thinkingLevels, asked, chosen }) => {
  const model = { provider: 'anthropic', id: 'claude', thinkingLevels } as unknown as ModelOption;

  expect(settingsForModel(model, asked as ThinkingLevel)?.thinkingLevel ?? null).toBe(
    chosen as ThinkingLevel | null,
  );
});
