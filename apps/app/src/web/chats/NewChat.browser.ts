import type { Page } from '@playwright/test';
import {
  expect,
  fakeBackend,
  keepScreen,
  sheetSettled,
  test,
} from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

import { fixtureEvent } from '~/web/calendar/event.fixture';

// Stays in a browser: phone safe areas, sheets, touch, geometry, animations and typing in
// CodeMirror.

const FITTING = [
  'html',
  'body',
  '.app-shell',
  '.workspace-main',
  '.main-content',
  '.new-chat',
  '.new-chat-splash',
];

const assertFits = async (page: Page) => {
  expect(
    await page.evaluate(
      (selectors) =>
        selectors.map((selector) => {
          const element = document.querySelector(selector);

          if (!element) return { selector, missing: true };

          const overflowY =
            selector === '.new-chat-splash'
              ? 0
              : Math.max(0, element.scrollHeight - element.clientHeight);

          return {
            selector,
            overflowY,
            overflowX: Math.max(0, element.scrollWidth - element.clientWidth),
          };
        }),
      FITTING,
    ),
  ).toEqual(FITTING.map((selector) => ({ selector, overflowY: 0, overflowX: 0 })));
  expect(
    await page.evaluate(() => {
      const header = document.querySelector('.topbar')?.getBoundingClientRect();
      const splash = document.querySelector('.new-chat-splash')?.getBoundingClientRect();
      const composer = document.querySelector('.composer-wrap')?.getBoundingClientRect();

      return (
        !!header &&
        !!splash &&
        !!composer &&
        header.top >= 0 &&
        splash.height > 0 &&
        header.bottom <= splash.top &&
        splash.bottom <= composer.top &&
        composer.bottom <= innerHeight
      );
    }),
  ).toBe(true);
};

const nextFrames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );

const assertSheetCleanup = async (page: Page) => {
  await expect(
    page.locator('.bottom-sheet-overlay, .side-sheet-overlay, [role="dialog"]'),
  ).toHaveCount(0);
  await expect(page.locator('body')).not.toHaveAttribute('aria-hidden');
  await nextFrames(page);
  await assertFits(page);
  expect(
    await page.evaluate(() => {
      const shell = document.querySelector('.app-shell');

      return Array.from(document.body.querySelectorAll('*'))
        .filter((element) => {
          if (!shell || shell.contains(element) || element.contains(shell)) return false;

          const style = getComputedStyle(element);

          return /auto|scroll/.test(style.overflowY) && element.scrollHeight > element.clientHeight;
        })
        .map((element) => ({
          tag: element.tagName,
          class: element.className,
          client: element.clientHeight,
          scroll: element.scrollHeight,
        }));
    }),
  ).toEqual([]);
};

const openModel = async (page: Page) => {
  const model = page.locator('[aria-label^="Model (applies"]');

  await page.locator('.cm-content').focus();
  await expect(model).toBeVisible();
  await model.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.locator('.bottom-sheet-overlay[data-expanded]:not([data-entering])'),
  ).toBeVisible();
  await expect(page.locator('.bottom-sheet-content [inert]')).toHaveCount(0);
};

const resize = async (page: Page, height: number) => {
  await page.setViewportSize({ width: 390, height });
  await expect
    .poll(() => page.locator('.app-shell').evaluate((shell) => shell.clientHeight))
    .toBe(height);

  if (height < 600) await expect(page.locator('html')).toHaveAttribute('data-keyboard');
  else await expect(page.locator('html')).not.toHaveAttribute('data-keyboard');
};

const searchModels = (page: Page) => page.locator('input[aria-label="Search models"]');

const checkModelRecovery = async (page: Page) => {
  for (const dismissal of ['close', 'escape', 'selection']) {
    await openModel(page);
    await searchModels(page).focus();
    await page.keyboard.insertText('Second');
    await expect(page.locator('.model-row')).toHaveCount(1);
    await resize(page, 400);
    await resize(page, 844);

    if (dismissal === 'close') {
      await page.locator('[aria-label="Close model"]').click();
    } else {
      await page.locator('.model-row').focus();
      await page.keyboard.press(dismissal === 'escape' ? 'Escape' : 'Enter');
    }

    await assertSheetCleanup(page);
    await keepScreen(page, `empty-chat-after-model-${dismissal}`);
  }

  await openModel(page);
  await searchModels(page).focus();
  await resize(page, 400);
  await page.locator('[aria-label="Close model"]').click();
  await expect(page.locator('.bottom-sheet-overlay')).toHaveCount(0);
  await resize(page, 844);
  await assertSheetCleanup(page);
};

// On a phone the sheet's heading, close button and all, sits under its content, so a tap beside the
// sheet closes it.
const checkNavigationRecovery = async (page: Page) => {
  for (const dismissal of ['outside', 'escape']) {
    await page.locator('[aria-label="Open navigation"]').click();

    const overlay = page.locator('.side-sheet-overlay:not([data-entering])');

    await expect(overlay).toBeVisible();

    if (dismissal === 'outside') {
      const width = page.viewportSize()?.width ?? 0;

      await overlay.click({ position: { x: width - 8, y: 400 } });
    } else {
      await expect(page.locator('.side-sheet-dialog:focus-within')).toBeAttached();
      await page.keyboard.press('Escape');
    }

    await assertSheetCleanup(page);
    await keepScreen(page, `empty-chat-after-tickets-${dismissal}`);
  }
};

const ENTRY = new URL('./NewChat.fixture.tsx', import.meta.url);

const navigate = async (
  page: Page,
  openFixture: OpenFixture,
  search: string,
  width: number,
  height: number,
) => {
  await page.setViewportSize({ width, height });
  await openFixture(ENTRY, { search });
  await expect(page.locator('.cm-content')).toBeAttached();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.evaluate((phone) => {
    document.documentElement.style.setProperty('--safe-top', `${phone ? 59 : 0}px`);
    document.documentElement.style.setProperty('--safe-bottom', `${phone ? 34 : 0}px`);
  }, width <= 760);
};

const fakeNewChatBackend = (
  page: Page,
  onRequest?: (request: Request) => Promise<Response | undefined>,
) =>
  fakeBackend(page, async (request) => {
    const response = await onRequest?.(request);

    if (response) return response;

    if (new URL(request.url).pathname === '/api/events') {
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(': fixture\n\n'));
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      );
    }

    return Response.json({ error: 'No live APIs in this fixture' }, { status: 503 });
  });

test.describe('on a phone', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

  test("shows the account's usage as a ring that opens its limits whole", async ({
    page,
    openFixture,
  }) => {
    await fakeNewChatBackend(page);

    for (const width of [320, 390]) {
      await navigate(page, openFixture, '?usage', width, 844);

      const ring = page.getByRole('button', { name: 'Weekly usage 100%' });

      await page.locator('.composer-wrap .cm-content').tap();
      await ring.scrollIntoViewIfNeeded();
      await expect(ring).toBeInViewport({ ratio: 0.99 });
      await ring.tap();
      await sheetSettled(page);
      await expect(
        page.locator('[role="meter"][aria-label="Weekly window usage"]'),
      ).toHaveAttribute('aria-valuenow', '100');
      await expect(
        page.locator('[role="meter"][aria-label="Five-hour window usage"]'),
      ).toHaveAttribute('aria-valuenow', '3');
      await page.keyboard.press('Escape');
      await expect(page.locator('.bottom-sheet-overlay')).toHaveCount(0);
    }
  });
});

test("holds the status line's place while the model and limits load, so the toolbar's buttons stay put", async ({
  page,
  openFixture,
}) => {
  await fakeNewChatBackend(page);
  await navigate(page, openFixture, '?agent-held', 1280, 900);
  await expect(page.locator('.composer-skeleton-status')).toBeAttached();

  const toolbar = () =>
    page.evaluate(() =>
      ['.composer', '.composer .send-button'].map((selector) => {
        const box = document.querySelector(selector)?.getBoundingClientRect();

        return box && [box.left, box.top, box.width, box.height].map(Math.round);
      }),
    );

  const loading = await toolbar();

  await page.evaluate('window.releaseAgent()');
  await expect(page.locator('.runtime-statusline')).toBeVisible();
  await expect(page.locator('.composer-skeleton-status')).toHaveCount(0);
  expect(await toolbar()).toEqual(loading);
});

const composerBox = (page: Page) =>
  page.locator('.composer').evaluate((composer) => {
    const { left, top, width, height } = composer.getBoundingClientRect();

    return [left, top, width, height].map(Math.round);
  });

test.describe('on a phone, while the model and limits load', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

  for (const near of [true, false]) {
    test(`the composer holds its size from the first paint${near ? ' with the account near its limit' : ''}`, async ({
      page,
      openFixture,
    }) => {
      await fakeNewChatBackend(page);
      await navigate(page, openFixture, `?agent-held${near ? '&usage' : ''}`, 390, 844);
      await expect(page.locator('.composer-skeleton-status')).toBeAttached();

      const loading = await composerBox(page);

      expect(loading[3]).toBeLessThan(110);

      await page.evaluate('window.releaseAgent()');
      await expect(page.locator('.composer-skeleton-status')).toHaveCount(0);
      await expect(page.locator('.runtime-usage-ring')).toHaveAttribute(
        'aria-label',
        near ? /usage \d+%/ : 'Usage unavailable, n/a',
      );
      expect(await composerBox(page)).toEqual(loading);
    });
  }
});

const PLAN = 'todo-12345678-1234-4234-8234-123456789abc';

const linkRow = (page: Page) => page.getByRole('group', { name: 'Where and links' });

const linkChip = (page: Page, title: string) =>
  page.getByRole('button', { name: `Remove link to ${title}` });

const expectOnlyInLinkRow = async (page: Page, title: string) => {
  await expect(
    linkRow(page).getByRole('button', { name: `Remove link to ${title}` }),
  ).toBeVisible();
  await expect(linkChip(page, title)).toHaveCount(1);
  // The greeting has no link of its own; the Todos card may list the todo, never with an ×.
  await expect(page.locator('.new-chat-splash').getByRole('button', { name: /link/i })).toHaveCount(
    0,
  );
};

test('shows the todo or event a chat starts from in the Link row, sends it, and removes it', async ({
  page,
  openFixture,
}) => {
  const posted: unknown[] = [];
  const id = '12345678-1234-4234-8234-123456789abc';

  await fakeNewChatBackend(page, async (request) => {
    const path = new URL(request.url).pathname;

    if (path === `/api/calendar/event-${id}`) {
      return Response.json({ ...fixtureEvent, id: `event-${id}`, title: 'Plan the release' });
    }

    if (path === '/api/chats' && request.method === 'POST') {
      posted.push(await request.json());

      return Response.json({ error: 'Fixture keeps the draft open.' }, { status: 503 });
    }

    return undefined;
  });

  for (const kind of ['todo', 'event']) {
    await navigate(page, openFixture, `?link=${kind}-${id}`, 1280, 900);

    await expectOnlyInLinkRow(page, 'Plan the release');
    await expect(
      linkRow(page).locator(kind === 'todo' ? '.lucide-list-todo' : '.lucide-calendar-days'),
    ).toHaveCount(1);
    expect(posted.length).toBe(kind === 'todo' ? 0 : 1);

    if (kind === 'event') {
      await linkChip(page, 'Plan the release').click();
      await expect(linkChip(page, 'Plan the release')).toHaveCount(0);
    }

    await page.locator('.cm-content').focus();
    await page.keyboard.insertText('Discuss the release.');

    const send = page.locator('[aria-label="Send message"]');

    await expect(send).toBeEnabled();
    await send.click();
    await expect(page.getByText('Fixture keeps the draft open.')).toBeVisible();
  }

  expect(posted).toEqual([
    expect.objectContaining({
      content: 'Discuss the release.',
      planningSource: { kind: 'todo', id: `todo-${id}` },
    }),
    expect.objectContaining({ content: 'Discuss the release.' }),
  ]);
  expect(posted[0]).not.toHaveProperty('links');
  expect(posted[1]).not.toHaveProperty('links');
  expect(posted[1]).not.toHaveProperty('planningSource');
});

const linkTicket = async (page: Page, key: string, phone: boolean) => {
  if (phone) {
    await page.getByRole('button', { name: 'Message options' }).tap();
    await sheetSettled(page);
    await page.getByRole('menuitem', { name: 'Link a todo, event, ticket or pull request' }).tap();
    await sheetSettled(page);
  } else {
    await page.getByRole('button', { name: 'Link a todo, event, ticket or pull request' }).click();
    await expect(page.locator('[role=dialog]:focus-within')).toBeAttached();
  }

  await page.keyboard.type(key);

  const item = page.getByRole('menuitemcheckbox', { name: new RegExp(key) });

  await (phone ? item.tap() : item.click());
  await expect(linkChip(page, `Jira ticket ${key}`)).toBeVisible();

  if (phone) {
    await page
      .getByRole('button', { name: 'Close link a todo, event, ticket or pull request' })
      .tap();
  } else {
    await page.getByRole('searchbox').fill('');
    await page.keyboard.press('Escape');
  }

  await expect(page.locator('.link-picker-popover')).toHaveCount(0);
};

const rowFits = (page: Page) =>
  linkRow(page).evaluate(
    (row) => row.scrollWidth <= row.clientWidth && row.getBoundingClientRect().right <= innerWidth,
  );

test.describe('the Link row', () => {
  // The greeting types itself out, which a screenshot would catch halfway.
  test.use({ reducedMotion: 'reduce' });

  test('a todo and a ticket share the Link row as one kind of chip', async ({
    page,
    openFixture,
  }) => {
    await fakeNewChatBackend(page);
    await navigate(page, openFixture, `?link=${PLAN}`, 1440, 900);
    await expectOnlyInLinkRow(page, 'Plan the release');
    await keepScreen(page, 'link-row-todo-1440');
    await linkTicket(page, 'PROJ-5340', false);
    await expect(linkChip(page, 'Plan the release')).toBeVisible();
    expect(await rowFits(page)).toBe(true);
    expect(await chipsFit(page)).not.toContain(false);
    await keepScreen(page, 'link-row-todo-and-ticket-1440');
  });

  test.describe('on a phone', () => {
    test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

    test('shows links in the chips under the field, beside the model, for a todo and a ticket', async ({
      page,
      openFixture,
    }) => {
      await fakeNewChatBackend(page);

      await navigate(page, openFixture, `?link=${PLAN}`, 390, 844);
      await page.locator('.composer-wrap .cm-content').tap();
      await expect(page.locator('.composer-wrap .composer-chips')).toBeVisible();
      await linkChip(page, 'Plan the release').scrollIntoViewIfNeeded();
      await expect(linkChip(page, 'Plan the release')).toBeInViewport();
      await expectOnlyInLinkRow(page, 'Plan the release');
      await keepScreen(page, 'link-row-todo-390');

      await linkTicket(page, 'PROJ-5340', true);
      await assertSheetCleanup(page);
      await linkChip(page, 'Plan the release').scrollIntoViewIfNeeded();
      await expect(linkChip(page, 'Plan the release')).toBeInViewport();
      expect(await chipsFit(page)).not.toContain(false);
      await keepScreen(page, 'link-row-todo-and-ticket-390');

      await linkChip(page, 'Plan the release').tap();
      await linkChip(page, 'Jira ticket PROJ-5340').tap();
      await page.locator('.cm-content').blur();
      await expect(page.locator('.composer-wrap .link-chip')).toHaveCount(0);
      await expect(page.locator('[aria-label^="Model (applies"]')).toBeVisible();
    });
  });
});

const checkKeyboardRecovery = async (page: Page, openFixture: OpenFixture) => {
  for (const variant of ['', '?next', '?project']) {
    await navigate(page, openFixture, variant, 390, 844);
    await assertFits(page);
    await resize(page, 400);
    expect(
      await page.evaluate(() => {
        const splash = document.querySelector('.new-chat-splash');
        const composer = document.querySelector('.composer-wrap')?.getBoundingClientRect();

        if (!splash || !composer) return false;

        splash.scrollTop = splash.scrollHeight;

        const last = splash.lastElementChild?.getBoundingClientRect();

        return (
          !!last &&
          splash.clientHeight > 0 &&
          last.bottom <= splash.getBoundingClientRect().bottom + 1 &&
          composer.bottom <= innerHeight
        );
      }),
    ).toBe(true);
    await keepScreen(page, `empty-chat-keyboard${variant.replace('?', '-')}`);
    await resize(page, 844);
    await assertFits(page);
  }
};

test.describe('the real empty chat', () => {
  test.beforeEach(async ({ page }) => {
    await fakeNewChatBackend(page);
    await page.addInitScript(() => {
      Object.assign(globalThis, { process: { env: { VIRT_ON: '1' } } });
    });
  });

  test.describe('without motion', () => {
    test.use({ reducedMotion: 'reduce' });

    test('stays within mobile safe areas at phone and desktop sizes', async ({
      page,
      openFixture,
    }) => {
      for (const [width, height] of [
        [320, 568],
        [390, 844],
        [1440, 900],
      ] as const) {
        await navigate(page, openFixture, '', width, height);
        await assertFits(page);
        await keepScreen(page, `empty-chat-${width}x${height}`);
      }
    });

    test('stays within mobile safe areas after keyboard changes', async ({ page, openFixture }) => {
      await checkKeyboardRecovery(page, openFixture);
    });
  });

  test('stays within mobile safe areas after sheet dismissal', async ({ page, openFixture }) => {
    await navigate(page, openFixture, '', 390, 844);
    await checkModelRecovery(page);
    await checkNavigationRecovery(page);
  });
});

const DOWN = 2.4;

const watchEye = () => {
  const seen: { x: number; y: number }[] = [];

  const note = () => {
    requestAnimationFrame(note);

    const canvas = document.querySelector<HTMLCanvasElement>('.new-chat-mark .dither-eye');

    if (!canvas?.width) return;

    const edge = Math.round(canvas.width * 0.28);
    const across = canvas.width - 2 * edge;
    const dots = canvas.getContext('2d')?.getImageData(edge, edge, across, across).data ?? [];
    const lit: { x: number; y: number }[] = [];

    for (let at = 0; at < dots.length; at += 4) {
      const colorful = (dots[at + 1] ?? 0) > (dots[at] ?? 0) + 60;

      if (colorful) lit.push({ x: (at / 4) % across, y: Math.floor(at / 4 / across) });
    }

    if (!lit.length) return;

    const middle = (axis: 'x' | 'y') =>
      lit.reduce((sum, dot) => sum + dot[axis], 0) / lit.length - (across - 1) / 2;

    seen.push({ x: middle('x'), y: middle('y') });
  };

  Object.assign(globalThis, { eyeLooks: seen });
  requestAnimationFrame(note);
};

const looks = (page: Page, from = 0) =>
  page.evaluate(
    (start) => (Reflect.get(globalThis, 'eyeLooks') as { x: number; y: number }[]).slice(start),
    from,
  );

const looked = async (page: Page) => (await looks(page)).length;

test("has the greeting's mascot read its greeting, then look down at the caret while the owner types", async ({
  page,
  openFixture,
}) => {
  await fakeNewChatBackend(page);
  await page.addInitScript(watchEye);
  await navigate(page, openFixture, '', 1280, 900);
  await expect(page.locator('.new-chat-mark')).toBeAttached();
  await expect(page.locator('.new-chat-avatar')).toHaveCount(0);

  // It reads its greeting as it types out, ending to the right, then looks back up, and the caret
  // blinks twice after the last letter, then is gone instead of blinking on.
  await expect
    .poll(async () => {
      const seen = await looks(page);
      const end = seen.findIndex(({ x, y }) => x > 2 && y > DOWN);

      return end >= 0 && seen.slice(end).some(({ x, y }) => Math.hypot(x, y) < 0.5);
    })
    .toBe(true);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document
            .getAnimations()
            .find((animation) => Reflect.get(animation, 'animationName') === 'typed-caret')
            ?.playState === 'finished' &&
          getComputedStyle(document.querySelector('#new-chat-title') ?? document.body, '::after')
            .opacity === '0',
      ),
    )
    .toBe(true);

  const typing = await looked(page);

  await page.locator('.cm-content').focus();
  await page.keyboard.insertText('Look');
  await expect
    .poll(async () => (await looks(page, typing)).some(({ x, y }) => x < -1.5 && y > DOWN))
    .toBe(true);

  const further = await looked(page);

  await page.keyboard.insertText(' at this, further along'.repeat(3));
  await expect
    .poll(async () => (await looks(page, further)).some(({ x, y }) => x > -1 && y > DOWN))
    .toBe(true);

  const idle = await looked(page);

  await expect.poll(async () => (await looks(page, idle)).some(({ y }) => y < 0.5)).toBe(true);
});

test("the greeting's mascot holds still, looking ahead, under reduced motion", async ({
  page,
  openFixture,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fakeNewChatBackend(page);
  await page.addInitScript(watchEye);
  await navigate(page, openFixture, '', 1280, 900);
  await expect(page.locator('.mascot-hero')).toHaveAttribute('data-awake', 'false');

  await page.mouse.move(20, 880);
  await page.locator('.cm-content').focus();
  await page.keyboard.insertText('Look');
  await expect.poll(() => looked(page)).toBeGreaterThan(30);

  const seen = await looks(page);

  expect(Math.max(...seen.map(({ x, y }) => Math.hypot(x, y)))).toBeLessThan(0.5);
  expect(new Set(seen.map(({ x, y }) => `${x} ${y}`)).size).toBe(1);
});

test("Home has Customize Home in its corner under the top bar, and a project's new chat has none", async ({
  page,
  openFixture,
}) => {
  await fakeNewChatBackend(page);
  await navigate(page, openFixture, '', 2000, 900);

  const customize = page.getByRole('link', { name: 'Customize Home' });

  await expect(customize).toHaveAttribute('href', '/settings/home');

  const [link, main, header, corner] = await Promise.all([
    customize.boundingBox(),
    page.locator('.main-content').boundingBox(),
    page.locator('.topbar').boundingBox(),
    page.locator('.home-usage[data-corner="top-right"]').boundingBox(),
  ]);

  if (!link || !main || !header) throw new Error('Home is missing a part.');

  const rightEdge = corner ? corner.x : main.x + main.width;

  expect(rightEdge - (link.x + link.width)).toBeLessThan(16);
  expect(link.y - main.y).toBeLessThan(16);
  expect(link.y).toBeGreaterThanOrEqual(header.y + header.height);

  await page.mouse.move(600, 600);
  await page.mouse.move(link.x + link.width / 2 - 4, link.y + link.height / 2);
  await page.mouse.move(link.x + link.width / 2, link.y + link.height / 2);
  await expect(page.getByRole('tooltip')).toHaveText('Customize Home');
  await assertFits(page);

  await navigate(page, openFixture, '?in-project', 1280, 900);
  // The composer's placeholder can ask the same, so the intro is read from its own paragraph.
  await expect(page.locator('.new-chat-intro')).toHaveText(
    'What are we working on in Example project?',
  );
  await expect(page.getByRole('link', { name: 'Customize Home' })).toHaveCount(0);
});

test('a chat that fails to start gives the box back with its text, focused to carry on', async ({
  page,
  openFixture,
}) => {
  let fail: () => void = () => {};

  await fakeNewChatBackend(page, async (request) => {
    if (new URL(request.url).pathname !== '/api/chats') return undefined;

    await new Promise<void>((resolve) => {
      fail = resolve;
    });

    return Response.json({ error: 'Visor is restarting.' }, { status: 503 });
  });
  await navigate(page, openFixture, '', 1280, 900);

  const box = page.locator('.composer .cm-content');

  await box.click();
  await page.keyboard.type('Force push now');
  await page.keyboard.press('Enter');
  await expect(page.locator('.new-chat-starting')).toContainText('Force push now');
  await expect(box).toHaveAttribute('contenteditable', 'false');

  fail();
  await expect(page.getByText('Visor is restarting.')).toBeVisible();
  await expect(box).toHaveText('Force push now');
  await expect(box).toBeFocused();
});

const PULL = {
  repository: 'acme/example-project',
  number: 1329,
  title: 'Resources update',
  url: 'https://github.com/acme/example-project/pull/1329',
  author: 'owner',
  draft: false,
  state: 'open',
  branch: 'PROJ-5334-settings-update',
  base: 'main',
  additions: 1,
  deletions: 1,
  review: 'approved',
  mergeable: 'mergeable',
  checks: 'passed',
  labels: [],
  updatedAt: '2026-11-10T10:00:00.000Z',
};

const fakeProjectChat = async (page: Page) => {
  const posted: unknown[] = [];
  let answer = () => {};

  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });

  await fakeNewChatBackend(page, async (request) => {
    const path = new URL(request.url).pathname;

    if (path === '/api/github/pulls') {
      await answered;

      return Response.json({ login: 'owner', authored: [PULL], reviewing: [] });
    }

    if (path === '/api/github/pulls/acme/example-project/1329') {
      return Response.json({ pull: PULL });
    }

    if (path === '/api/jira/issues/PROJ-5334') {
      return Response.json({
        key: 'PROJ-5334',
        status: 'In Review',
        statusCategory: 'indeterminate',
        url: 'https://jira.example/browse/PROJ-5334',
      });
    }

    if (path === '/api/chats' && request.method === 'POST') {
      posted.push(await request.json());

      return Response.json({ error: 'Fixture keeps the draft open.' }, { status: 503 });
    }

    return undefined;
  });

  return { posted, answer };
};

const whereChip = (page: Page, label: string) =>
  page.getByRole('button', { name: `Where Visor edits: ${label}` });

const chipsFit = (page: Page) =>
  page.locator('.new-chat-links .filter-chip').evaluateAll((chips) =>
    chips
      .filter((chip) => chip.getClientRects().length > 0)
      .map((chip) => {
        chip.scrollIntoView({ block: 'nearest', inline: 'nearest' });

        const box = chip.getBoundingClientRect();
        const row = chip.closest('.composer-chips')?.getBoundingClientRect();

        return (
          box.height >= (innerWidth <= 760 ? 44 : 32) &&
          box.left >= (row?.left ?? 0) - 1 &&
          box.right <= (row?.right ?? innerWidth) + 1
        );
      }),
  );

const sendDraft = async (page: Page) => {
  await page.locator('.cm-content').focus();
  await page.keyboard.insertText('Pick up the review comments.');
  await page.locator('[aria-label="Send message"]').click();
  await expect(page.getByText('Fixture keeps the draft open.')).toBeVisible();
};

test('opens the Where menu upward, and a worktree links its ticket and then its pull request', async ({
  page,
  openFixture,
}) => {
  const { posted, answer } = await fakeProjectChat(page);

  await navigate(page, openFixture, '?in-project', 1280, 900);
  await whereChip(page, 'In the directory').click();

  const menu = page.getByRole('menu', { name: 'Where Visor edits' });

  await expect(menu.locator(':focus-within, :focus').first()).toBeAttached();

  const [box, chip] = await Promise.all([
    menu.boundingBox(),
    whereChip(page, 'In the directory').boundingBox(),
  ]);

  expect(box && chip && box.y + box.height <= chip.y).toBe(true);
  await expect(menu.getByRole('menuitemradio')).toHaveText([
    /In the directory/,
    /New worktree from the default branch/,
    /PROJ-5334-settings-update.*ago.*PROJ-5334 · In Review/,
    /PROJ-5011-drizzle-seeds.*ago.*PROJ-5011 · In Progress/,
  ]);
  await keepScreen(page, 'links-where-menu-desktop');
  await menu.getByRole('menuitemradio', { name: /PROJ-5334-settings-update/ }).click();

  await expect(whereChip(page, 'PROJ-5334-settings-update')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Jira ticket PROJ-5334, In Review' })).toBeVisible();
  await expect(page.locator('.new-chat-finding')).toHaveText('finding PR…');
  await keepScreen(page, 'links-finding-pr-desktop');

  answer();
  await expect(
    page.getByRole('link', { name: /^Pull request example-project#1329/ }),
  ).toBeVisible();
  await expect(page.locator('.new-chat-finding')).toHaveCount(0);
  expect(await chipsFit(page)).not.toContain(false);
  await keepScreen(page, 'links-linked-desktop');

  await sendDraft(page);
  expect(posted).toEqual([
    expect.objectContaining({
      folder: '/tmp/example-project',
      mode: 'worktree',
      worktree: '/tmp/example-project.worktrees/PROJ-5334',
      links: {
        linkedTicket: { key: 'PROJ-5334' },
        pullRequest: 'https://github.com/acme/example-project/pull/1329',
      },
    }),
  ]);
});

test.describe('the directory on a phone', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

  const openDirectory = async (page: Page) => {
    await page.getByRole('button', { name: 'Message options' }).tap();
    await sheetSettled(page);
  };

  test("opens from + as a sheet of 48px rows, and the links' chips are 44px inside the composer", async ({
    page,
    openFixture,
  }) => {
    const { answer } = await fakeProjectChat(page);

    await navigate(page, openFixture, '?in-project', 390, 844);
    await openDirectory(page);
    await expect(page.getByRole('menuitem', { name: 'Directory' })).toContainText(
      'In the directory',
    );
    await page.getByRole('menuitem', { name: 'Directory' }).tap();
    await sheetSettled(page);

    const rows = page.getByRole('menuitemradio');

    await expect(rows).toHaveCount(4);

    for (const height of await rows.evaluateAll((items) =>
      items.map((item) => item.getBoundingClientRect().height),
    )) {
      expect(height).toBeGreaterThanOrEqual(48);
    }

    await keepScreen(page, 'links-where-sheet-phone');
    await rows.filter({ hasText: 'PROJ-5334-settings-update' }).tap();
    await expect(page.locator('.new-chat-finding')).toBeVisible();
    await assertSheetCleanup(page);
    expect(await chipsFit(page)).toEqual([true, true]);
    answer();
    await expect(
      page.getByRole('link', { name: /^Pull request example-project#1329/ }),
    ).toBeVisible();
    expect(await chipsFit(page)).toEqual([true, true]);
    await keepScreen(page, 'links-chips-phone');
    await openDirectory(page);
    await expect(page.getByRole('menuitem', { name: 'Directory' })).toContainText(
      'PROJ-5334-settings-update',
    );
  });
});

test.describe('choosing a directory outside projects', () => {
  for (const [width, height] of [
    [1280, 900],
    [390, 844],
  ] as const) {
    test(`types a path with suggestions under home at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      const posted: unknown[] = [];

      await fakeNewChatBackend(page, async (request) => {
        const url = new URL(request.url);

        if (url.pathname === '/api/folders') {
          return Response.json(
            url.searchParams.get('q')?.startsWith('~/ho')
              ? [{ path: '/home/owner/homelab', label: '~/homelab' }]
              : [
                  { path: '/home/owner/homelab', label: '~/homelab' },
                  { path: '/home/owner/notes', label: '~/notes' },
                ],
          );
        }

        if (url.pathname === '/api/folders/check') {
          return Response.json({ path: '/home/owner/homelab' });
        }

        if (url.pathname === '/api/chats' && request.method === 'POST') {
          posted.push(await request.json());

          return Response.json({ error: 'Fixture keeps the draft open.' }, { status: 503 });
        }

        return undefined;
      });
      await navigate(page, openFixture, '', width, height);

      if (width < 500) {
        await page.getByRole('button', { name: 'Message options' }).click();
        await sheetSettled(page);
        await page.getByRole('menuitem', { name: 'Directory' }).click();
        await sheetSettled(page);
      } else await page.getByRole('button', { name: 'Where Visor works: No directory' }).click();

      await page.getByRole('menuitem', { name: 'Choose directory…' }).click();

      const field = page.getByRole('searchbox', { name: 'Directory path' });

      await expect(field).toBeFocused();
      await expect(page.getByRole('menuitem')).toHaveText(['~/homelab', '~/notes']);
      await page.keyboard.type('ho');
      await expect(page.getByRole('menuitem')).toHaveText(['~/homelab']);
      await keepScreen(page, `links-choose-folder-${width}`);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');

      await expect(page.locator('[aria-label="Where Visor works: homelab"]')).toBeAttached();
      await assertSheetCleanup(page);
      await sendDraft(page);
      expect(posted).toEqual([
        expect.objectContaining({ folder: '/home/owner/homelab', mode: 'folder' }),
      ]);
    });
  }

  test('Enter takes the typed path, with no suggestion left over from shorter text', async ({
    page,
    openFixture,
  }) => {
    const checked: string[] = [];

    await fakeNewChatBackend(page, async (request) => {
      const url = new URL(request.url);

      if (url.pathname === '/api/folders') {
        return Response.json(
          {
            '~/': [
              { path: '/home/owner/development', label: '~/development' },
              { path: '/home/owner/notes', label: '~/notes' },
            ],
            '~/development/': [
              { path: '/home/owner/development/visor', label: '~/development/visor' },
            ],
          }[url.searchParams.get('q') ?? ''] ?? [],
        );
      }

      if (url.pathname === '/api/folders/check') {
        checked.push(url.searchParams.get('path') ?? '');

        return Response.json({ error: 'No directory at ~/development/zzz.' }, { status: 400 });
      }

      return undefined;
    });
    await navigate(page, openFixture, '', 1280, 900);
    await page.getByRole('button', { name: 'Where Visor works: No directory' }).click();
    await page.getByRole('menuitem', { name: 'Choose directory…' }).click();
    await expect(page.getByRole('menuitem')).toHaveText(['~/development', '~/notes']);

    await page.keyboard.type('development/');
    await expect(page.getByRole('menuitem')).toHaveText(['~/development/visor']);
    await page.keyboard.type('zzz');
    await page.keyboard.press('Enter');

    await expect(page.getByRole('alert')).toHaveText('No directory at ~/development/zzz.');
    expect(checked).toEqual(['~/development/zzz']);
    await expect(page.getByRole('menuitem', { name: /^~\// })).toHaveCount(0);
  });
});
