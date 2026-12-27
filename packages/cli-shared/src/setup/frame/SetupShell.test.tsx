import { afterEach, expect, test } from 'bun:test';

import { API_PATHS } from '@visor/shared/api/api-paths';

import { openSetup } from './setup-driver.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const open = async (...given: Parameters<typeof openSetup>) => {
  const page = await openSetup(...given);

  cleanups.push(page.leave);

  return page;
};

const HERE = '/work/portal-gun';

test('Enter alone walks a new owner through every step and into Visor', async () => {
  const page = await open({ setup: { repositoryHere: async () => HERE } });

  for (const step of [1, 2, 3, 4]) {
    await page.sees(`Step ${step} of 8`);

    if (step === 2) await page.press('G');

    if (step === 3) {
      await page.sees('Continue without a model');
      await page.press('G');
    }

    if (step === 4) await page.sees('1 of 1 required tools ready');

    await page.enter();
  }

  await page.sees('Add portal-gun');
  await page.enter();
  await page.gone('Add portal-gun');
  await page.enter();
  await page.sees('Step 6 of 8');
  await page.enter();
  await page.sees('Install 2 and continue');
  await page.enter();
  await page.sees('2 of 2 installed');
  await page.sees('Start using Visor');
  expect(page.settings()).toMatchObject({ setupComplete: false });
  await page.enter();
  await page.gone('Step 8 of 8');
  await page.until(() => page.settings().setupComplete === true);
  expect(page.sentTo(API_PATHS.projects)).toEqual([{ paths: [HERE] }]);
});

test('clicks do the same, and the list on the left only opens steps already reached', async () => {
  const page = await open();

  await page.click('Skills');
  await page.click('Continue');
  await page.sees('Step 2 of 8');
  await page.click('GitHub Light');
  await page.until(() => page.theme() === 'github-light');
  await page.click('Continue');
  await page.sees('Step 3 of 8');
  await page.click('You ');
  await page.sees('Step 1 of 8');
  await page.click('Models');
  await page.sees('Step 3 of 8');
});

test('Esc goes back a step and a number to one already reached', async () => {
  const page = await open();

  await page.sees('Step 1 of 8');
  await page.enter();
  await page.sees('Step 2 of 8');
  await page.press('G');
  await page.enter();
  await page.sees('Step 3 of 8');
  await page.press('ESCAPE');
  await page.sees('Step 2 of 8');
  await page.press('8');
  await page.press('3');
  await page.sees('Step 3 of 8');
});

test('a rerun opens with every step reached and keeps what was chosen', async () => {
  const page = await open({ settings: { setupRerun: true }, projects: [HERE] });

  await page.sees('Step 1 of 8');
  await page.press('8');
  await page.sees('portal-gun');
  await page.click('Start your first chat');
  await page.until(() => page.settings().setupComplete === true);
  expect(page.settings()).toMatchObject({ setupRerun: false });
  await page.sees('enter Start');
});

test('leaves out the skills the owner unchecks', async () => {
  const page = await open({ settings: { setupRerun: true } });

  await page.sees('Step 1 of 8');
  await page.press('7');
  await page.click('pr-babysit');
  await page.click('Install 1 and continue');
  await page.sees('Step 8 of 8');
  expect(page.sentTo(API_PATHS.installSkills)).toEqual([{ names: ['merge-conflict'] }]);
  expect(page.settings()).toMatchObject({ declinedSkills: ['pr-babysit'] });
});

test('skips the skills without installing any', async () => {
  const page = await open({ settings: { setupRerun: true } });

  await page.sees('Step 1 of 8');
  await page.press('7');
  await page.sees('Install 2 and continue');
  await page.click('Skip skills');
  await page.sees('Step 8 of 8');
  expect(page.sentTo(API_PATHS.installSkills)).toEqual([]);
});
