import { describe, expect, it } from 'bun:test';

import { getAiUsageKeyAction } from '@visor/cli-shared/views/ai-usage/ai-usage-keyboard';

describe('getAiUsageKeyAction', () => {
  it('disables refresh while loading without disabling other actions', () => {
    expect(getAiUsageKeyAction('r', true)).toBeNull();
    expect(getAiUsageKeyAction('m', true)).toBe('toggle-more');
  });
});
