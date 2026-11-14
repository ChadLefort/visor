import type { Capabilities } from '@visor/shared/capabilities';
import { expect, test } from '@visor/testing/browser.fixture';

import { settingsFixture } from './fixtures.test-utils';
import { openSettings } from './settings-layout.fixture';

const tool = (name: string, more: Partial<Capabilities['tools'][number]> = {}) => ({
  name,
  description: `The ${name} tool.`,
  required: false,
  deferred: false,
  tokens: 100,
  ...more,
});

const capabilities: Capabilities = {
  tools: [
    tool('bash'),
    tool('read'),
    tool('screen_open', { deferred: true }),
    tool('screen_click', { deferred: true }),
    tool('stage_report', { required: true }),
  ],
  skills: [
    { name: 'pr-babysit', description: 'Drive a PR.', path: '/s/a', manualOnly: false, tokens: 30 },
  ],
  mcpServers: [],
  webKeys: { brave: false, firecrawl: false },
};

// Vim is off on narrow screens.
test.use({ viewport: { width: 1280, height: 1400 } });

// The choices and switches are in CapabilitySettings.test.tsx; Vim finds its targets by layout.
test('Vim h and l step through the tool choices', async ({ page, openFixture }) => {
  const choices = page.locator('[aria-label="Show tools"]');
  const selected = choices.locator('.segment[data-selected]');

  await openSettings(page, openFixture, '/settings/tools', (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings')
      return Response.json({
        ...settingsFixture,
        restartRequired: false,
        settings: { ...settingsFixture.settings, disabledTools: ['bash', 'screen_open'] },
      });

    if (pathname.endsWith('/capabilities')) return Response.json(capabilities);

    return undefined;
  });
  await expect(page.locator('[aria-label="Tools"] .capability-name')).toHaveText([
    'bash',
    'read',
    'screen_open',
    'screen_click',
    'stage_report',
  ]);
  await page.evaluate('setVimMode(true)');
  await choices.locator('input').first().focus();
  await page.keyboard.press('l');
  await expect(selected).toHaveText('On 3');
  await page.keyboard.press('h');
  await expect(selected).toHaveText('All 5');

  // Space still picks a choice rather than starting a leader key.
  await choices.locator('input[value="Off"]').focus();
  await page.keyboard.press(' ');
  await expect(selected).toHaveText('Off 2');
});
