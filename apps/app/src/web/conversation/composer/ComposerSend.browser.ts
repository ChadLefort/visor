import type { Page } from '@playwright/test';
import {
  backendCaughtUp,
  expect,
  fakeBackend,
  keyHandled,
  test,
} from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

const FIXTURE = new URL('./ComposerSend.fixture.tsx', import.meta.url);

const heldBackend = async (page: Page) => {
  const sent: string[] = [];
  const answers: ((status: number) => void)[] = [];

  await fakeBackend(page, async (request) => {
    if (!new URL(request.url).pathname.endsWith('/messages')) return undefined;

    sent.push(((await request.json()) as { content: string }).content);

    const status = await new Promise<number>((resolve) => {
      answers.push(resolve);
    });

    return status === 200
      ? Response.json({ ok: true })
      : Response.json({ error: 'Visor is restarting.' }, { status });
  });

  return {
    sent,
    answer: async (status: number) => {
      await expect.poll(() => answers.length).toBeGreaterThan(0);
      answers.shift()?.(status);
    },
  };
};

const open = async (page: Page, openFixture: OpenFixture, vim: boolean, model = '') => {
  const backend = await heldBackend(page);

  await openFixture(FIXTURE, { search: `?vim=${vim ? 'on' : 'off'}&model=${model}` });
  await page.locator('.composer .cm-content').click();

  return {
    ...backend,
    text: () => page.evaluate('window.composerText()'),
    status: page.getByRole('status', { name: 'Send status' }),
  };
};

for (const vim of [true, false]) {
  test.describe(vim ? 'in Vim insert mode' : 'without Vim', () => {
    test('a steer leaves the composer as soon as it is sent, whatever is typed while it goes', async ({
      page,
      openFixture,
    }) => {
      const composer = await open(page, openFixture, vim);

      await page.keyboard.type('Force push now');
      await page.keyboard.press('Enter');
      await expect.poll(() => composer.sent).toEqual(['Force push now']);
      await expect.poll(composer.text).toBe('');
      await page.keyboard.press('Backspace');
      await composer.answer(200);
      await expect(composer.status).toHaveText('success');
      expect(await composer.text()).toBe('');

      await page.keyboard.type('Then tag it');
      await page.keyboard.press('Enter');
      await page.keyboard.type('and push');
      await composer.answer(200);
      await expect(composer.status).toHaveText('success');
      expect(composer.sent).toEqual(['Force push now', 'Then tag it']);
      expect(await composer.text()).toBe('and push');
    });

    test("Enter opens the model picker rather than send to a model that can't run", async ({
      page,
      openFixture,
    }) => {
      const composer = await open(page, openFixture, vim, 'unavailable');

      await expect(page.getByRole('button', { name: /Fixture, unavailable/ })).toBeVisible();
      await page.keyboard.type('Force push now');
      await page.keyboard.press('Enter');

      const picker = page.getByRole('dialog');

      await expect(picker.locator('.model-picker-alert strong')).toHaveText(
        'Fixture is unavailable',
      );
      await expect(page.locator('.model-unavailable')).toHaveCount(0);

      if (vim) {
        await page.keyboard.press('Escape');
        await expect(picker.locator('.model-search-field')).toHaveAttribute(
          'data-vim-mode',
          'normal',
        );
      }

      await page.keyboard.press('Escape');
      await expect(picker).toHaveCount(0);
      await page.getByRole('button', { name: 'Pick another model to send' }).click();
      await expect(picker).toBeVisible();
      await backendCaughtUp(page);
      expect(composer.sent).toEqual([]);
      expect(await composer.text()).toBe('Force push now');
    });

    test('a failed send comes back even when another went out while it hung', async ({
      page,
      openFixture,
    }) => {
      const composer = await open(page, openFixture, vim);

      await page.keyboard.type('Force push now');
      await page.keyboard.press('Enter');
      await expect.poll(() => composer.sent).toEqual(['Force push now']);
      await page.getByRole('button', { name: 'Send a reply' }).click();
      await expect.poll(() => composer.sent).toEqual(['Force push now', 'A reply']);
      await composer.answer(503);
      await expect.poll(composer.text).toBe('Force push now');
      await composer.answer(200);
      await expect(composer.status).toHaveText('success');
      expect(await composer.text()).toBe('Force push now');
    });

    test('a message to a subagent that fails comes back, though another followed it', async ({
      page,
      openFixture,
    }) => {
      const composer = await open(page, openFixture, vim);

      const toReviewer = async (text: string) => {
        await page.keyboard.type('@rev');
        await expect(
          page.locator(
            '[aria-label="Mentions"] [role=option] .inline-mention[title="Reviewer, working"]',
          ),
        ).toBeVisible();
        await page.keyboard.press('Enter');
        await page.keyboard.type(text);
        await page.keyboard.press('Enter');
      };

      await toReviewer('first look');
      await expect.poll(() => composer.sent).toEqual(['first look']);
      await toReviewer('second look');
      await expect.poll(() => composer.sent).toEqual(['first look', 'second look']);
      await composer.answer(503);
      await expect.poll(composer.text).toContain('first look');
      await composer.answer(200);
    });

    test('a send that fails puts its text back before anything typed since', async ({
      page,
      openFixture,
    }) => {
      const composer = await open(page, openFixture, vim);

      await page.keyboard.type('Force push now');
      await page.keyboard.press('Enter');
      await expect.poll(composer.text).toBe('');
      await page.keyboard.type('please');
      await composer.answer(503);
      await expect(composer.status).toHaveText('error');
      expect(await composer.text()).toBe('Force push now\n\nplease');
    });

    test('the keys that split and reopen a pane pass through the box', async ({
      page,
      openFixture,
    }) => {
      const composer = await open(page, openFixture, vim);

      await page.keyboard.type('Force push now');

      expect(await keyHandled(page, 'ControlOrMeta+Alt+Backslash')).toBe(false);
      expect(await keyHandled(page, 'ControlOrMeta+Shift+KeyU')).toBe(false);
      expect(await composer.text()).toBe('Force push now');
    });
  });
}
