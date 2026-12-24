import { afterEach, expect, test } from 'bun:test';

import { AUTH_ENDPOINTS } from '@visor/shared/auth/auth';

import { openSetup } from '../frame/setup-driver.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const open = async (...given: Parameters<typeof openSetup>) => {
  const page = await openSetup(...given);

  cleanups.push(page.leave);

  return page;
};

test('offers the name Git has and saves it with the step', async () => {
  const page = await open({ setup: { gitName: async () => 'Chell Johnson' } });

  await page.sees('Chell Johnson  From Git');
  expect(page.sentTo(AUTH_ENDPOINTS.profile)).toEqual([]);
  await page.enter();
  await page.sees('Step 2 of 8');
  expect(page.sentTo(AUTH_ENDPOINTS.profile)).toEqual([{ name: 'Chell Johnson' }]);
});

test('takes another name, and not an empty one', async () => {
  const page = await open();

  await page.sees('Step 1 of 8');
  await page.click('chell');
  await page.press('u', { ctrl: true });
  await page.sees('Enter a name.');
  await page.enter();
  await page.type('Wheatley');
  await page.gone('Enter a name.');
  await page.enter();
  await page.gone('Your name');
  await page.sees('Wheatley');
  expect(page.sentTo(AUTH_ENDPOINTS.profile)).toEqual([{ name: 'Wheatley' }]);
});

const PASSWORD = 'the cake is a lie';

test('takes a new password twice, and never draws it', async () => {
  const frames: string[] = [];
  const page = await open({ setup: { needsPassword: true } });

  const enters = async (text: string) => {
    await page.type(text);
    await page.sees('•'.repeat(text.length));
    frames.push(await page.frame());
  };

  await page.sees('Not set yet');
  await page.click('Password');
  await enters('too short');
  await page.sees('Enter 12');
  await page.enter();
  await page.press('u', { ctrl: true });
  await enters(PASSWORD);
  await page.enter();
  await page.sees('Type it again');
  await enters('the cake is real');
  await page.sees("don't match");
  await page.enter();
  expect(page.sentTo(AUTH_ENDPOINTS.password)).toEqual([]);
  await page.press('u', { ctrl: true });
  await page.paste(PASSWORD);
  await page.gone("don't match");
  await page.enter();
  await page.sees('Password set');
  expect(page.sentTo(AUTH_ENDPOINTS.password)).toEqual([{ password: PASSWORD }]);
  expect(frames.join()).not.toContain('cake');
});
