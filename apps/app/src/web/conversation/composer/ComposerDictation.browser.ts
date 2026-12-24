import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

const FIXTURE = new URL('./ComposerSend.fixture.tsx', import.meta.url);
const HYPER_D = 'Control+ControlOrMeta+Alt+Shift+KeyD';
const HEARD = 'run the tests';

const fakeMicrophone = () => {
  const context = new AudioContext();
  const tone = context.createOscillator();
  const gain = context.createGain();
  const out = context.createMediaStreamDestination();

  gain.gain.value = 0;
  tone.connect(gain).connect(out);
  tone.start();

  Object.assign(window, {
    talk: (on: boolean) => {
      void context.resume();
      gain.gain.value = on ? 0.6 : 0;
    },
  });
  navigator.mediaDevices.getUserMedia = async () =>
    new MediaStream(out.stream.getAudioTracks().map((track) => track.clone()));
};

const open = async (page: Page, openFixture: OpenFixture, search: string) => {
  const asked: string[] = [];
  const sent: string[] = [];

  await page.addInitScript(fakeMicrophone);
  await fakeBackend(page, async (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/speech') {
      return Response.json({ dictation: { state: 'ready', model: 'base.en' } });
    }

    if (pathname === '/api/speech/dictate') {
      asked.push(pathname);

      return Response.json({ text: HEARD });
    }

    if (pathname.endsWith('/messages')) {
      sent.push(((await request.json()) as { content: string }).content);

      return Response.json({ ok: true });
    }

    return undefined;
  });
  await openFixture(FIXTURE, { search });

  return {
    asked,
    sent,
    text: () => page.evaluate('window.composerText()'),
    talk: (on: boolean) => page.evaluate((loud) => Reflect.get(window, 'talk')(loud), on),
  };
};

test('the dictation key starts and finishes, and the words fade in after what was typed', async ({
  page,
  openFixture,
}) => {
  const composer = await open(page, openFixture, '?vim=off&dictation=ready');

  await page.locator('.composer .cm-content').click();
  await page.keyboard.type('Please');
  await page.keyboard.press(HYPER_D);
  await expect(page.getByRole('status').filter({ hasText: 'Dictating...' })).toBeVisible();
  await expect(page.locator('.dictation-levels > span')).toHaveCount(13);

  await page.keyboard.press(HYPER_D);
  await expect.poll(composer.text).toBe(`Please ${HEARD}`);
  await expect(page.locator('.dictated-word')).toHaveText(['run', 'the', 'tests']);
  await expect(page.locator('.dictation-bar')).toHaveCount(0);
  await expect(page.locator('.composer .cm-content')).toBeFocused();
});

test('Escape cancels dictation and Whisper never hears it', async ({ page, openFixture }) => {
  const composer = await open(page, openFixture, '?vim=on&dictation=ready');

  await page.getByRole('button', { name: 'Dictate' }).click();
  await expect(page.getByRole('button', { name: 'Finish dictation' })).toBeVisible();
  await page.keyboard.press('Escape');

  await expect(page.locator('.dictation-bar')).toHaveCount(0);
  expect(await composer.text()).toBe('');
  expect(composer.asked).toEqual([]);
});

test('without Whisper there is no mic to dictate with', async ({ page, openFixture }) => {
  await open(page, openFixture, '?vim=off');

  await expect(page.locator('.composer .cm-content')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dictate' })).toHaveCount(0);
});

const status = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });

test('a chat that opens in voice mode starts muted, and the key unmutes it', async ({
  page,
  openFixture,
}) => {
  const composer = await open(page, openFixture, '?vim=off&dictation=ready&voice=on');

  await expect(status(page, 'Muted')).toBeVisible();
  expect(composer.sent).toEqual([]);

  // oxlint-disable-next-line visor/comments -- Chromium suspends audio until the page has had a press
  await page.getByRole('status', { name: 'Send status' }).click();
  await page.keyboard.press(HYPER_D);
  await expect(status(page, 'Listening...')).toBeVisible();

  await page.getByRole('button', { name: 'End voice mode' }).click();
  await expect(page.locator('.dictation-bar')).toHaveCount(0);
});

test('voice mode sends what you say once you pause, and stops listening while Visor talks', async ({
  page,
  openFixture,
}) => {
  const composer = await open(page, openFixture, '?vim=off&dictation=ready&voice=on');

  const talking = (on: boolean) =>
    page.evaluate((now) => Reflect.get(window, 'visorTalking')(now), on);

  // oxlint-disable-next-line visor/comments -- Chromium suspends audio until the page has had a press
  await page.getByRole('status', { name: 'Send status' }).click();
  await page.keyboard.press(HYPER_D);
  await expect(status(page, 'Listening...')).toBeVisible();
  await composer.talk(true);
  await page.waitForTimeout(600);
  await composer.talk(false);
  await expect.poll(() => composer.sent, { timeout: 5000 }).toEqual([HEARD]);

  await talking(true);
  await expect(status(page, 'Visor is talking...')).toBeVisible();
  await composer.talk(true);
  await page.waitForTimeout(600);
  await composer.talk(false);
  await page.waitForTimeout(1600);
  expect(composer.sent).toEqual([HEARD]);

  await talking(false);
  await expect(status(page, 'Listening...')).toBeVisible();
});
