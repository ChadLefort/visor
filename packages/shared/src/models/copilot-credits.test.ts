import { expect, test } from 'bun:test';

import { copilotCreditsPath, parseCopilotCredits } from './copilot-credits';

const item = { model: 'GPT-6 Luna', grossQuantity: 12.5, grossAmount: 0.125, netAmount: 0 };

test('asks for one login’s credits, for a month or a day', () => {
  const path = 'organizations/acme/settings/billing/ai_credit/usage?user=chell&year=2026';

  expect(copilotCreditsPath('acme', 'chell', '2026-09')).toBe(`${path}&month=9`);
  expect(copilotCreditsPath('acme', 'chell', '2026-09-04')).toBe(`${path}&month=9&day=4`);
});

test('reads what the login used, however GitHub capitalizes it', () => {
  expect(parseCopilotCredits({ user: 'Chell', usageItems: [item] }, 'chell')).toEqual([
    { model: 'GPT-6 Luna', credits: 12.5, worth: 0.125, billed: 0 },
  ]);
});

test.each([
  ['somebody else', { user: 'wheatley', usageItems: [item] }],
  ['the whole organization', { usageItems: [item] }],
  ['nothing it knows', { user: 'chell', usageItems: 'none' }],
])('takes nothing from an answer about %s', (_case, body) => {
  expect(parseCopilotCredits(body, 'chell')).toBeNull();
});
