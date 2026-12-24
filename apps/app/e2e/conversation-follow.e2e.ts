import type { APIRequestContext, Page } from '@playwright/test';
import * as z from 'zod/mini';

import { demoWrite, expect, test, visit } from './demo.fixture';

// A chat follows its reply to the bottom as it streams, through everything that grows under it,
// until the owner scrolls back to read. Each test starts a chat of its own on the demo, whose
// scripted model streams "Explain it at length" as a reply of about 5 KB in seventeen steps.

const LONG = 'Explain it at length.';

const ChatSchema = z.object({ key: z.string() });

const startChat = async (request: APIRequestContext, content: string, directory: string) => {
  const response = await demoWrite(
    request,
    'POST',
    '/api/chats',
    { content, mode: 'folder', folder: directory },
    201,
  );

  return ChatSchema.parse(await response.json()).key;
};

const panel = (page: Page) => page.locator('main .conversation-panel');

const transcript = (page: Page) => panel(page).locator('.timeline');

const jumpButton = (page: Page) => panel(page).getByRole('button', { name: 'Jump to latest' });

const fromBottom = (page: Page) =>
  transcript(page).evaluate(
    (element) => element.scrollHeight - element.scrollTop - element.clientHeight,
  );

/**
 * Watches the transcript from here on: whether "Jump to latest" ever shows, and the furthest the
 * view is from the bottom after each change has been pinned. Its observer comes after the
 * transcript's own, so it reads each change once the transcript has had its turn, before paint.
 */
const watch = (page: Page) =>
  transcript(page).evaluate((element) => {
    const content = element.firstElementChild;
    const main = element.closest('main');
    const notes = document.body.dataset;

    notes.jumpShown = 'false';
    notes.worstFromBottom = '0';

    new MutationObserver(() => {
      if (
        [...(main?.querySelectorAll('button') ?? [])].some((button) =>
          button.textContent?.includes('Jump to latest'),
        )
      ) {
        notes.jumpShown = 'true';
      }
    }).observe(main ?? document.body, { subtree: true, childList: true });

    const observer = new ResizeObserver(() => {
      const distance = element.scrollHeight - element.scrollTop - element.clientHeight;

      notes.worstFromBottom = String(Math.max(Number(notes.worstFromBottom), distance));
    });

    observer.observe(element);

    if (content) observer.observe(content);
  });

const watched = (page: Page) =>
  page.evaluate(() => ({
    jumpShown: document.body.dataset.jumpShown === 'true',
    worstFromBottom: Number(document.body.dataset.worstFromBottom),
  }));

const composer = (page: Page) => panel(page).getByRole('textbox', { name: 'Message Visor' });

const send = async (page: Page, text: string) => {
  await composer(page).fill(text);
  await panel(page).getByRole('button', { name: 'Send message' }).click();
};

const replied = (page: Page) => expect(panel(page).locator('.message-partial')).toHaveCount(0);

const pinnedThroughout = async (page: Page) => {
  await expect.poll(() => fromBottom(page)).toBeLessThan(2);
  await expect(jumpButton(page)).toHaveCount(0);

  const { jumpShown, worstFromBottom } = await watched(page);

  expect(jumpShown, 'Jump to latest showed').toBe(false);
  expect(worstFromBottom, 'the furthest from the bottom after a change').toBeLessThan(2);
};

const openChat = async (
  page: Page,
  request: APIRequestContext,
  repository: string,
  first: string,
) => {
  const key = await startChat(request, first, repository);

  await visit(page, `/chat/${key}`);
  await expect(transcript(page)).toBeVisible();
};

// The owner's fingers resting on a trackpad nudge it a pixel or two, as they lift after a scroll.
const nudge = async (page: Page) => {
  await transcript(page).hover();
  await page.mouse.wheel(0, -2);
};

const step = (page: Page, number: number) =>
  expect(panel(page).getByRole('heading', { name: `Step ${number}`, exact: true })).toBeAttached();

for (const phone of [false, true]) {
  test.describe(phone ? 'on a phone' : 'on a desktop', () => {
    test.use(
      phone
        ? {
            viewport: { width: 390, height: 844 },
            hasTouch: true,
            isMobile: true,
          }
        : { viewport: { width: 1280, height: 800 } },
    );

    test('a long streamed reply stays pinned to the bottom throughout', async ({
      page,
      request,
      demo,
    }) => {
      await openChat(page, request, demo.repository, 'Draft a short note for the team.');
      await expect(panel(page).getByText('Want it shorter, or grouped by area?')).toBeVisible();
      await watch(page);
      await send(page, LONG);
      await step(page, 3);
      await nudge(page);
      // A draft of several lines grows the composer, which shrinks the transcript, as it streams.
      await composer(page).pressSequentially('One');

      for (const line of ['two', 'three', 'four']) {
        await composer(page).press('Shift+Enter');
        await composer(page).pressSequentially(line);
      }

      await step(page, 9);
      await step(page, 17);
      await replied(page);
      await pinnedThroughout(page);
    });

    test("a ticket chat's tool cards, links and artifact keep it pinned", async ({
      page,
      request,
      demo,
    }) => {
      await openChat(page, request, demo.repository, 'Look at TEST-428 for me.');
      await watch(page);
      await expect(panel(page).getByText('Reading the login code.')).toBeVisible();
      await nudge(page);
      await expect(panel(page).getByText(/now falls back to/)).toBeAttached();
      await replied(page);
      await pinnedThroughout(page);
    });

    test('scrolling back stops following; Jump to latest resumes it', async ({
      page,
      request,
      demo,
    }) => {
      await openChat(page, request, demo.repository, 'Draft a short note for the team.');
      await expect(panel(page).getByText('Want it shorter, or grouped by area?')).toBeVisible();
      await send(page, LONG);
      await step(page, 3);

      const box = await transcript(page).boundingBox();

      if (!box) throw new Error('The transcript has no box.');

      if (phone) {
        // A finger drags the transcript down the screen, which scrolls it up.
        const session = await page.context().newCDPSession(page);

        const x = box.x + box.width / 2;
        const y = box.y + box.height / 3;

        await session.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x, y }],
        });

        for (let down = 20; down <= 300; down += 20) {
          await session.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{ x, y: y + down }],
          });
        }

        await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.wheel(0, -600);
      }

      await expect(jumpButton(page)).toBeVisible();
      await step(page, 12);
      expect(await fromBottom(page)).toBeGreaterThan(200);

      await jumpButton(page).click();
      await expect(jumpButton(page)).toHaveCount(0);
      await watch(page);
      await replied(page);
      await pinnedThroughout(page);

      await send(page, 'Thanks, that helps.');
      await expect(panel(page).getByText('Noted: "Thanks, that helps."')).toBeVisible();
      await replied(page);
      await pinnedThroughout(page);
      await expect(panel(page).locator('.outline-mark[aria-current="location"]')).toHaveAttribute(
        'aria-label',
        'User: Thanks, that helps.',
      );
    });
  });
}
