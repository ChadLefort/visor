import { mkdir } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

import type { Page } from '@playwright/test';

import { CROWDED_TITLES, expect, POPUP_VIEW, test } from './page.fixture';

test.use(POPUP_VIEW);

// With POPUP_SCREENSHOTS set to a folder, each view is saved there to look over by eye.
const screenshot = async (page: Page, name: string) => {
  const directory = process.env.POPUP_SCREENSHOTS;

  if (!directory) return;

  if (!isAbsolute(directory)) throw new Error('POPUP_SCREENSHOTS must be an absolute path.');

  await page.evaluate('document.fonts.ready.then(() => true)');
  await page.evaluate(
    'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))',
  );

  const height = await page.evaluate(() =>
    Math.min(document.body.getBoundingClientRect().height, innerHeight),
  );

  if (height <= 0) throw new Error('Popup has no visible height.');

  await mkdir(directory, { recursive: true });
  await page.screenshot({
    path: join(directory, `${name}.png`),
    clip: { x: 0, y: 0, width: 400, height },
    scale: 'css',
  });
};

const visibleEndpoint = (endpoint: 'first' | 'last') => `(() => {
  const list = document.querySelector('.conversation-list');
  const row = list.${endpoint === 'first' ? 'firstElementChild' : 'lastElementChild'};
  const viewport = list.getBoundingClientRect();
  const bounds = row.getBoundingClientRect();
  return bounds.top >= viewport.top - 1 && bounds.bottom <= viewport.bottom + 1;
})()`;

test('crowded popup keeps full accessible titles, bounded rows, and reachable keyboard selection', async ({
  page,
  openPopup,
}) => {
  await openPopup({ paired: true, instanceName: 'MacBook', conversations: CROWDED_TITLES });
  await expect(page.locator('.conversation-choice')).toHaveCount(CROWDED_TITLES.length);
  await page.evaluate('document.fonts.ready.then(() => true)');

  expect(
    await page.evaluate(`(() => {
      const rows = [...document.querySelectorAll('.conversation-choice')];
      return rows.every((row, index) => {
        const bounds = row.getBoundingClientRect();
        const title = row.querySelector('.conversation-title');
        const text = title.getBoundingClientRect();
        const previous = rows[index - 1]?.getBoundingClientRect();
        return bounds.height >= 40 && (!previous || bounds.top >= previous.bottom + 3) &&
          text.top >= bounds.top && text.bottom <= bounds.bottom &&
          text.left >= bounds.left && text.right <= bounds.right &&
          text.height <= parseFloat(getComputedStyle(title).lineHeight) * 2 + 1 &&
          title.scrollWidth <= title.clientWidth + 1;
      });
    })()`),
  ).toBe(true);
  expect(
    await page.evaluate(`(() => {
      const value = document.querySelector('.instance-value');
      const label = value.querySelector('.instance-label').getBoundingClientRect();
      const status = value.querySelector('.instance-status').getBoundingClientRect();
      return status.left - label.right >= 8 && status.right <= value.getBoundingClientRect().right;
    })()`),
  ).toBe(true);
  expect(
    await page.evaluate(`document.documentElement.scrollWidth <= 400 &&
      document.documentElement.scrollHeight <= 600 && document.body.scrollHeight <= 600 &&
      document.querySelector('.capture-header').getBoundingClientRect().height <= 48`),
  ).toBe(true);
  expect(await page.evaluate(visibleEndpoint('first'))).toBe(true);

  for (const title of CROWDED_TITLES)
    await expect(
      page.getByRole('radio', { name: title || 'Untitled conversation', exact: true }),
    ).toBeAttached();

  await screenshot(page, 'crowded-top');
  await page
    .locator('.conversation-title')
    .first()
    .click({ position: { x: 20, y: 12 } });
  await expect(page.locator('.conversation-choice:first-child[data-selected]')).toBeAttached();
  await page.keyboard.press('ArrowUp');
  await expect(
    page.locator('.conversation-choice:last-child[data-selected][data-focus-visible]'),
  ).toBeAttached();
  expect(await page.evaluate(visibleEndpoint('last'))).toBe(true);
  expect(await page.evaluate('window.scrollY')).toBe(0);
  await screenshot(page, 'crowded-bottom');
  await page.keyboard.press('ArrowDown');
  await expect(
    page.locator('.conversation-choice:first-child[data-selected][data-focus-visible]'),
  ).toBeAttached();
  expect(await page.evaluate(visibleEndpoint('first'))).toBe(true);
});

test('long instance names leave room for availability in the trigger and menu', async ({
  page,
  openPopup,
}) => {
  await openPopup({ paired: true, instanceName: 'MacStudioWithoutSpaces'.repeat(2).slice(0, 40) });
  await expect(page.locator('.conversation-choice').first()).toBeAttached();
  await screenshot(page, 'long-instance');
  expect(
    await page.evaluate(`(() => {
      const value = document.querySelector('.instance-value');
      const label = value.querySelector('.instance-name');
      const local = value.querySelector('.instance-local').getBoundingClientRect();
      const status = value.querySelector('.instance-status').getBoundingClientRect();
      return label.scrollWidth > label.clientWidth && status.left - local.right >= 8 &&
        status.right <= value.getBoundingClientRect().right && document.documentElement.scrollWidth <= 400;
    })()`),
  ).toBe(true);
  await page.locator('.select-trigger').click();
  await expect(page.getByRole('listbox')).toBeAttached();
  expect(
    await page.evaluate(`(() => {
      const options = [...document.querySelectorAll('[role=option]')];
      return options.length === 4 && options.every(option => {
        const label = option.querySelector('.instance-label').getBoundingClientRect();
        const status = option.querySelector('.instance-status').getBoundingClientRect();
        const bounds = option.getBoundingClientRect();
        return status.left - label.right >= 8 && label.top >= bounds.top && label.bottom <= bounds.bottom &&
          bounds.left >= 0 && bounds.right <= 400;
      }) && options[2].getAttribute('aria-disabled') === 'true';
    })()`),
  ).toBe(true);
  await screenshot(page, 'long-instance-menu');
});

test('saved badges and status dots identify the paired system independently of selection', async ({
  page,
  openPopup,
}) => {
  await openPopup({ paired: true, instanceName: 'MacBook' });
  await expect(page.locator('.conversation-choice').first()).toBeAttached();
  expect(
    await page.evaluate(`(() => {
      const badge = document.querySelector('.instance-value .instance-badge');
      return getComputedStyle(badge.querySelector('svg')).color === getComputedStyle(badge).color;
    })()`),
  ).toBe(true);
  await page.locator('.select-trigger').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('listbox')).toBeAttached();
  expect(
    await page.evaluate(`Array.from(document.querySelectorAll('[role=option]'), option => ({
      name: option.getAttribute('aria-label'),
      status: option.querySelector('.instance-status-text')?.textContent ?? option.querySelector('.instance-status').getAttribute('aria-label'),
      state: option.querySelector('.instance-status').dataset.state,
      color: getComputedStyle(option.querySelector('.instance-badge')).backgroundColor,
      image: option.querySelector('.instance-badge svg').getBoundingClientRect().width > 0 &&
        Boolean(option.querySelector('.instance-badge svg path').getAttribute('d'))
    }))`),
  ).toEqual([
    {
      name: 'MacBook (This system), Online',
      status: 'Online',
      state: 'online',
      color: 'rgb(0, 0, 0)',
      image: true,
    },
    {
      name: 'Tower, Online',
      status: 'Online',
      state: 'online',
      color: 'rgb(233, 84, 32)',
      image: true,
    },
    {
      name: 'Offline laptop, Offline',
      status: 'Offline',
      state: 'offline',
      color: 'rgb(86, 156, 214)',
      image: true,
    },
    {
      name: 'iMac, Not checked',
      status: 'Not checked',
      state: 'checking',
      color: 'rgb(0, 0, 0)',
      image: true,
    },
  ]);
  expect(
    await page.evaluate(`(() => {
      const paths = [...document.querySelectorAll('[role=option]')].map(option => option.querySelector('.instance-badge svg path').getAttribute('d'));
      return paths[0] === paths[3] && paths[0] !== paths[1] && paths[1] !== paths[2];
    })()`),
  ).toBe(true);
  await expect(page.getByRole('option', { name: 'iMac, Not checked', exact: true })).toBeAttached();
  await expect(
    page.getByRole('option', { name: 'MacBook (This system), Online', exact: true }),
  ).toBeAttached();
  await screenshot(page, 'instance-menu');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('.instance-value .instance-name')).toHaveText('iMac');
  expect(
    await page.evaluate(`({
      local: Boolean(document.querySelector('.instance-value .instance-local')),
      status: document.querySelector('.instance-value .instance-status-text').textContent,
      state: document.querySelector('.instance-value .instance-status').dataset.state
    })`),
  ).toEqual({ local: false, status: 'Not checked', state: 'checking' });
  await expect(page.locator('body')).toContainText('iMac conversation');
  await expect(page.locator('.pending')).toHaveCount(0);
  await screenshot(page, 'unchecked-instance');
  await page.locator('.select-trigger').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('listbox')).toBeAttached();
  expect(
    await page.evaluate(
      `Array.from(document.querySelectorAll('[role=option]')).filter(option => option.querySelector('.instance-local')).map(option => option.getAttribute('aria-label'))`,
    ),
  ).toEqual(['MacBook (This system), Online']);
});

for (const scenario of [
  {
    name: 'empty',
    options: { paired: true, conversations: [] },
    text: 'No conversations available.',
  },
  { name: 'offline', options: { paired: true, offline: true }, text: 'Visor is offline.' },
  {
    name: 'restricted',
    options: { paired: true, sourceUrl: 'chrome://extensions/' },
    text: 'Chrome’s own pages can’t be captured.',
  },
  { name: 'pending', options: { paired: true, pending: true }, text: 'Finding conversations…' },
  {
    name: 'connected',
    options: { connected: true },
    text: 'Captures aren’t redacted. Check for sensitive information.',
  },
  { name: 'pairing', options: {}, text: 'Connect your desktop app' },
]) {
  test(`${scenario.name} popup stays readable within the popup viewport`, async ({
    page,
    openPopup,
  }) => {
    await openPopup(scenario.options);
    await expect(page.locator('body')).toContainText(scenario.text);
    await page.evaluate('document.fonts.ready.then(() => true)');
    expect(
      await page.evaluate(
        `document.documentElement.scrollWidth <= 400 && document.body.scrollHeight <= 600`,
      ),
    ).toBe(true);

    if (scenario.name === 'connected') {
      expect(
        await page.evaluate(`(() => {
          const warning = document.querySelector('.capture-warning').getBoundingClientRect();
          const control = document.querySelector('.agent-control').getBoundingClientRect();
          const copy = document.querySelector('.agent-control-copy').getBoundingClientRect();
          const track = document.querySelector('.switch-track').getBoundingClientRect();
          const input = document.querySelector('.switch input');
          const buttons = [...document.querySelectorAll('.actions button')].map(button => button.getBoundingClientRect());
          return !input.checked && !input.disabled && copy.right + 16 <= track.left &&
            copy.top >= control.top && copy.bottom <= control.bottom && track.right <= control.right &&
            buttons.every(button => warning.bottom <= button.top && button.bottom <= control.top);
        })()`),
      ).toBe(true);
    }

    if (scenario.name === 'offline') {
      await expect(page.locator('.select-trigger')).toHaveText('No instances');
      await expect(page.locator('footer')).toContainText('Paired with Mac Studio');
      await expect(
        page.locator('footer').getByRole('button', { name: 'Disconnect' }),
      ).toBeVisible();
    }

    await screenshot(page, scenario.name);
  });
}

test('the popup follows the system between dark and light', async ({ page, openPopup }) => {
  await openPopup({ paired: true });

  const scheme = () =>
    expect.poll(() => page.evaluate('getComputedStyle(document.documentElement).colorScheme'));

  await page.emulateMedia({ colorScheme: 'dark' });
  await scheme().toBe('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await scheme().toBe('light');
  await page.emulateMedia({ colorScheme: 'dark' });
  await scheme().toBe('dark');
});
