import type { Locator, Page } from '@playwright/test';
import { todo } from '@visor/shared/todos/todo.fixture';
import { expect, fakeBackend, test, typeSequence } from '@visor/testing/browser/browser.fixture';
import * as z from 'zod/mini';

import { cronFixture } from '~/web/crons/sidebar-conversations.fixture';

import { todosBackend } from './todos-backend.fixture';
import type { TodosSeed } from './todos-backend.fixture';

const open = async (
  page: Page,
  openFixture: (entry: URL) => Promise<void>,
  seed: TodosSeed = {},
) => {
  await fakeBackend(page, todosBackend(seed).handleRequest);
  await openFixture(new URL('./Todos.fixture.tsx', import.meta.url));
  await expect(page.locator('input[aria-label="Add a todo"]')).toBeAttached();
  await expect(page.locator('.todo-row').first()).toBeAttached();
};

// Rows that just appeared, or moved, hold every Start for a moment; a press waits it out.
const settled = (page: Page) => expect(page.locator('.todos-page[data-settling]')).toHaveCount(0);

const search = (page: Page) => page.getByRole('searchbox', { name: 'Search todos' });
const searchButton = (page: Page) => page.getByRole('button', { name: 'Search todos' });
const filterButton = (page: Page) => page.getByRole('button', { name: /^Filter todos/ });

const grown = (dialog: Locator) =>
  dialog.evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  );

for (const [width, isMobile] of [
  [390, true],
  [1280, false],
] as const) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 844 }, isMobile });

    test('the title row names the page over quick capture, whose add button sits inside it', async ({
      page,
      openFixture,
    }) => {
      await open(page, openFixture);
      expect(
        await page.evaluate(() => {
          const rect = (selector: string) => {
            const element = document.querySelector(selector);

            if (!element) throw new Error(`No ${selector}.`);

            return element.getBoundingClientRect();
          };

          const todos = rect('.todos-page');
          const field = rect('.todo-capture-form');
          const add = rect('button[aria-label="Add todo"]');
          const box = rect('h1');

          return {
            heading: document.querySelector('h1')?.textContent,
            top: box.top - todos.top <= 32 && box.bottom <= field.top,
            inside: add.left >= field.left && add.right <= field.right && add.top >= field.top,
          };
        }),
      ).toEqual({ heading: 'Todos', top: true, inside: true });
    });

    test('a schedule chip with a long name keeps its next run in view, cutting only the name', async ({
      page,
      openFixture,
    }) => {
      await fakeBackend(
        page,
        todosBackend({
          dashboard: {
            crons: [
              {
                ...cronFixture,
                name: 'Water the companion cube and check every enrichment center on the way',
                runs: [],
                nextRunAt: '2099-07-14T09:00:00.000Z',
                context: { todoIds: [todo.id] },
              },
            ],
          },
        }).handleRequest,
      );
      await openFixture(new URL('./Todos.fixture.tsx', import.meta.url), {
        search: `?todo=${todo.id}`,
      });

      const chip = page.locator('.item-schedule');
      const next = chip.locator('.item-schedule-next');

      await expect(next).toHaveText(/^· Next /);

      const [box, inner, clipped] = await Promise.all([
        chip.boundingBox(),
        next.boundingBox(),
        next.evaluate((element) => element.scrollWidth > element.clientWidth),
      ]);

      expect(clipped).toBe(false);
      expect(box && inner && inner.x + inner.width <= box.x + box.width).toBe(true);
    });

    test("completing a repeating todo in its editor says so under the header, beside nothing in the title's row", async ({
      page,
      openFixture,
    }) => {
      await fakeBackend(
        page,
        todosBackend({
          todos: [
            {
              ...todo,
              dueAt: '2099-07-14T09:00:00.000Z',
              timeZone: 'UTC',
              repeat: { kind: 'interval', every: 24, unit: 'hours' },
            },
          ],
        }).handleRequest,
      );
      await openFixture(new URL('./Todos.fixture.tsx', import.meta.url), {
        search: `?todo=${todo.id}`,
      });

      const dialog = page.locator('.item-modal');
      const title = dialog.getByRole('textbox', { name: 'Todo title' });

      await expect(title).toBeVisible();
      await dialog.locator('.todo-check').click();

      const status = dialog.getByRole('status');

      await expect(status).toHaveText('Occurrence completed. The next one is added.');

      const [field, line] = await Promise.all([title.boundingBox(), status.boundingBox()]);

      expect(field?.width).toBeGreaterThan(150);
      expect(line && field && line.y >= field.y + field.height).toBe(true);
    });

    test('details fit: links, the editor, the choices and Start wrap without scrolling sideways', async ({
      page,
      openFixture,
    }) => {
      await fakeBackend(
        page,
        todosBackend({
          todos: [{ ...todo, ticket: 'TEST-5394', project: '/repos/visor', notes: 'Notes.' }],
          dashboard: { projects: [{ path: '/repos/visor', name: 'visor' }] },
        }).handleRequest,
      );
      await openFixture(new URL('./Todos.fixture.tsx', import.meta.url), {
        search: `?todo=${todo.id}`,
      });

      const dialog = page.locator('.item-modal');

      await expect(dialog.getByRole('button', { name: 'Start TEST-5394' })).toBeVisible();
      await expect(dialog.getByRole('tab', { name: 'Preview' })).toBeVisible();
      expect(
        await page.evaluate(() =>
          [...document.querySelectorAll('.item-modal .form-modal-body, .todo-start-bar')].map(
            (element) => element.scrollWidth <= element.clientWidth,
          ),
        ),
      ).toEqual([true, true]);
    });

    test('details are the Todos page wide, their notes fill them, and Focus fills a desktop window', async ({
      page,
      openFixture,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript(() =>
        localStorage.setItem(
          'visor:markdown-editor:layout',
          JSON.stringify({ state: { heights: { 'todo-notes': 150 } }, version: 1 }),
        ),
      );
      await fakeBackend(page, todosBackend({ todos: [written] }).handleRequest);
      await openFixture(new URL('./Todos.fixture.tsx', import.meta.url), {
        search: `?todo=${written.id}`,
      });

      const dialog = page.locator('.item-modal');
      const focus = dialog.getByRole('button', { name: 'Focus todo' });
      const notes = dialog.locator('.todo-notes .markdown-editor-panel:visible');
      const save = dialog.getByRole('button', { name: 'Save' });

      await expect(dialog.getByRole('tab', { name: 'Preview' })).toBeVisible();

      if (isMobile) {
        expect((await dialog.boundingBox())?.width).toBeCloseTo(width, 0);
        await expect(focus).toBeHidden();

        return;
      }

      expect((await dialog.boundingBox())?.width).toBeCloseTo(1080, 0);

      const fills = async (bottom: number) => {
        const [panel, start, saved, fits] = await Promise.all([
          notes.boundingBox(),
          dialog.getByRole('button', { name: 'Start TEST-5394' }).boundingBox(),
          save.boundingBox(),
          dialog
            .locator('.form-modal-body')
            .evaluate((body) => body.scrollHeight <= body.clientHeight),
        ]);

        expect(fits).toBe(true);
        expect(start && start.y + start.height <= bottom).toBe(true);
        expect(saved && saved.y + saved.height <= bottom).toBe(true);

        return panel ?? { width: 0, height: 0 };
      };

      const preview = await fills(844);

      await dialog.getByRole('tab', { name: 'Write' }).click();
      await expect(dialog.getByRole('separator', { name: 'Resize editor' })).toBeHidden();

      const write = await fills(844);

      expect(write.height).toBeCloseTo(preview.height, 0);
      await focus.focus();
      await page.keyboard.press('Enter');

      const exit = dialog.getByRole('button', { name: 'Exit focus todo' });

      await expect(exit).toHaveAttribute('aria-pressed', 'true');
      await grown(dialog);
      expect(await dialog.boundingBox()).toEqual({ x: 0, y: 0, width, height: 844 });

      const focused = await fills(844);

      // Their column runs to the details' 320px column, inside its 24px padding.
      expect(focused.width).toBeCloseTo(width - 320 - 2 * 24, 0);
      expect(focused.height).toBeGreaterThan(write.height);
      await page.setViewportSize({ width, height: 700 });
      await expect.poll(async () => (await notes.boundingBox())?.height).toBe(focused.height - 144);
      await fills(700);
      await page.setViewportSize({ width, height: 844 });
      await page.keyboard.press('Enter');
      await grown(dialog);
      expect((await dialog.boundingBox())?.width).toBeCloseTo(1080, 0);
    });

    test('the details show a long title whole, on as many lines as it takes, and Enter in it saves', async ({
      page,
      openFixture,
    }) => {
      const backend = todosBackend({ todos: [{ ...written, title: long }] });

      await fakeBackend(page, backend.handleRequest);
      await openFixture(new URL('./Todos.fixture.tsx', import.meta.url), {
        search: `?todo=${written.id}`,
      });

      const title = page.locator('.item-modal').getByRole('textbox', { name: 'Todo title' });

      await expect(title).toHaveValue(long);
      expect(
        await title.evaluate((field) => ({
          whole: field.scrollHeight <= field.clientHeight && field.scrollWidth <= field.clientWidth,
          lines: Math.round(
            field.clientHeight / Number.parseFloat(getComputedStyle(field).lineHeight),
          ),
        })),
      ).toEqual({ whole: true, lines: expect.any(Number) });
      expect(
        await title.evaluate(
          (field) => field.clientHeight / Number.parseFloat(getComputedStyle(field).lineHeight),
        ),
      ).toBeGreaterThan(1.5);
      await title.fill(`${long}!`);
      await page.keyboard.press('Enter');
      await expect(page.locator('.item-modal')).toBeHidden();
      expect(backend.requests[0]?.body).toMatchObject({ title: `${long}!` });
    });

    test("a selected row's ring shows whole, inside the view that scrolls the page", async ({
      page,
      openFixture,
    }) => {
      await open(page, openFixture, { todos: spread });
      await page.getByRole('button', { name: /^Completed/ }).focus();
      await page.keyboard.press('Enter');

      const rows = page.locator('.todo-row');

      await expect(rows).toHaveCount(spread.length);
      // The section clips what's outside it while it grows open.
      await page.waitForFunction(() =>
        document.getAnimations().every((animation) => animation.playState !== 'running'),
      );

      for (const row of await rows.all()) {
        await row.focus();
        await expect(row).toHaveAttribute('data-focus-visible');
        expect(await ringOutside(row)).toEqual({ left: 0, right: 0, top: 0, bottom: 0 });
      }
    });
  });
}

const spread = [
  { ...todo, title: 'First on the 14th', dueAt: '2099-07-14T09:00:00.000Z', timeZone: 'UTC' },
  {
    ...todo,
    id: 'todo-12345678-1234-4234-8234-123456789abd',
    title: 'Second on the 14th',
    dueAt: '2099-07-14T10:00:00.000Z',
    timeZone: 'UTC',
  },
  {
    ...todo,
    id: 'todo-12345678-1234-4234-8234-123456789abe',
    title: 'On the 15th',
    dueAt: '2099-07-15T09:00:00.000Z',
    timeZone: 'UTC',
  },
  { ...todo, id: 'todo-12345678-1234-4234-8234-123456789abf', title: 'Someday' },
  {
    ...todo,
    id: 'todo-12345678-1234-4234-8234-123456789ac0',
    title: 'Done already',
    completedAt: '2026-01-02T00:00:00.000Z',
  },
];

const ringOutside = (row: Locator) =>
  row.evaluate((element) => {
    const style = getComputedStyle(element);

    if (style.outlineStyle === 'none') throw new Error('The row shows no ring.');

    const reach = Math.max(
      0,
      Number.parseFloat(style.outlineOffset) + Number.parseFloat(style.outlineWidth),
    );

    let clip = element.parentElement;

    while (clip && getComputedStyle(clip).overflow === 'visible') clip = clip.parentElement;

    if (!clip) throw new Error('Nothing clips the row.');

    const box = element.getBoundingClientRect();
    const view = clip.getBoundingClientRect();
    const left = view.left + clip.clientLeft;
    const top = view.top + clip.clientTop;
    // The client size is whole pixels, so a part of one past it is the same pixel.
    const past = (overhang: number) => Math.max(0, Math.round(overhang));

    return {
      left: past(left - (box.left - reach)),
      right: past(box.right + reach - (left + clip.clientWidth)),
      top: past(top - (box.top - reach)),
      bottom: past(box.bottom + reach - (top + clip.clientHeight)),
    };
  });

// Under the 300 letters a title holds.
const long = Array.from({ length: 9 }, () => 'Water the companion cube').join(' and ');

test("a long title stays on one line as wide as its column, its details go under it, and its date sits in the row's middle", async ({
  page,
  openFixture,
}) => {
  await page.setViewportSize({ width: 1100, height: 844 });
  await open(page, openFixture, {
    todos: [
      { ...written, dueAt: '2099-07-14T09:00:00.000Z', timeZone: 'UTC' },
      {
        ...written,
        id: 'todo-12345678-1234-4234-8234-123456789abd',
        title: long,
        project: '/repos/visor',
        repeat: { kind: 'interval', every: 24, unit: 'hours' },
        urls: ['https://example.com/chamber-notes'],
        dueAt: '2099-07-14T10:00:00.000Z',
        timeZone: 'UTC',
      },
    ],
  });

  const title = page.locator('.todo-row-title', { hasText: 'Water the companion cube' });

  await expect(title).not.toHaveAttribute('title');
  await title.hover();
  await expect(page.getByRole('tooltip')).toHaveText(long);
  expect(
    await title.evaluate((element) => ({
      lines: Math.round(
        element.getBoundingClientRect().height /
          Number.parseFloat(getComputedStyle(element).lineHeight),
      ),
      cut: element.scrollWidth > element.clientWidth,
    })),
  ).toEqual({ lines: 1, cut: true });

  const place = await page.locator('.todo-row', { has: title }).evaluate((row) => {
    const box = (selector: string) => {
      const element = row.querySelector(selector);

      if (!element) throw new Error(`No ${selector}.`);

      return element.getBoundingClientRect();
    };

    const [card, name, main, details, end] = [
      row.getBoundingClientRect(),
      box('.todo-row-title'),
      box('.todo-row-main'),
      box('.todo-chips'),
      box('.todo-row-end'),
    ];

    return {
      wide: Math.abs(name.right - main.right) <= 1,
      under: details.top >= name.bottom,
      centred: Math.abs(end.top + end.height / 2 - (card.top + card.height / 2)) <= 1,
    };
  });

  expect(place).toEqual({ wide: true, under: true, centred: true });
});

test("a row's Start, menu and handle show on hover or focus, and the keyboard reaches them either way", async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, { todos: [plain, { ...plain, id: written.id, title: 'Second' }] });

  const row = page.locator('.todo-row').first();

  const controls = [
    row.getByRole('button', { name: 'Start chat' }),
    row.getByRole('button', { name: `More actions for ${plain.title}` }),
    row.getByRole('button', { name: `Drag ${plain.title}` }),
  ];

  await page.mouse.move(0, 0);

  for (const control of controls) await expect(control).toHaveCSS('opacity', '0');

  await row.hover();

  for (const control of controls) await expect(control).toHaveCSS('opacity', '1');

  await page.locator('.todo-row').nth(1).hover();
  await expect(controls[0]).toHaveCSS('opacity', '0');
  await row.focus();

  for (const control of controls) await expect(control).toHaveCSS('opacity', '1');

  await page.keyboard.press('ArrowLeft');
  await expect(controls[2]).toBeFocused();
});

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`a row dragged by the keyboard lands in its new place, sliding there unless motion is reduced (${reducedMotion})`, async ({
    page,
    openFixture,
  }) => {
    await page.emulateMedia({ reducedMotion });
    await open(page, openFixture, {
      todos: [plain, { ...plain, id: written.id, title: 'Second' }],
    });

    const rows = page.locator('.todo-row');
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label'));

    await rows.nth(1).focus();
    await page.keyboard.press('ArrowLeft');
    await expect.poll(focused).toBe('Drag Second');
    await page.keyboard.press('Enter');

    for (let step = 0; step < 4 && !(await focused())?.startsWith('Insert before'); step++) {
      await page.keyboard.press('ArrowUp');
    }

    await page.evaluate(() => {
      const seen: string[] = [];

      Object.assign(window, { seen });

      const watch = () => {
        for (const animation of document.getAnimations()) {
          if (animation.id === 'todo-row-move') seen.push(animation.id);
        }

        requestAnimationFrame(watch);
      };

      watch();
    });
    await page.keyboard.press('Enter');
    await expect(rows.first()).toContainText('Second');
    await page.waitForFunction(() =>
      document.getAnimations().every((animation) => animation.id !== 'todo-row-move'),
    );

    const slid = await page.evaluate(
      () => 'seen' in window && Array.isArray(window.seen) && window.seen.length > 0,
    );

    expect(slid).toBe(reducedMotion === 'no-preference');
  });
}

test('with Vim on, Ctrl+J and Ctrl+K move between quick capture and the list, which j and k step through', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, {
    todos: [
      { ...todo, dueAt: '2099-07-14T09:00:00.000Z', timeZone: 'UTC' },
      {
        ...todo,
        id: 'todo-12345678-1234-4234-8234-123456789abd',
        title: 'Second todo',
        dueAt: '2099-07-15T09:00:00.000Z',
        timeZone: 'UTC',
      },
    ],
  });
  await page.evaluate('window.vimMode(true)');

  const rows = page.locator('.todo-row');

  await rows.first().focus();
  await page.keyboard.press('j');
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(capture(page)).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(searchButton(page)).toBeFocused();
  await page.keyboard.press('Control+j');
  await expect(capture(page)).toHaveAttribute('data-vim', 'normal');
  await page.keyboard.press('Control+j');
  await expect(page.locator('.todos-list :focus')).toBeAttached();
});

test('with Vim on, Ctrl+J from the top bar past the narrow page lands in it, and Ctrl+K goes back', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, { todos: spread });
  await page.evaluate('window.vimMode(true)');

  const notifications = page.getByRole('button', { name: 'Notifications' });

  await notifications.focus();
  await page.keyboard.press('Control+j');
  await expect(page.locator('.todos-heading :focus')).toBeAttached();
  await page.keyboard.press('Control+k');
  await expect(notifications).toBeFocused();

  const work = page.getByRole('link', { name: 'Work' });

  await work.focus();
  await page.keyboard.press('Control+l');
  await expect(page.locator('.todos-page :focus')).toBeAttached();
  await page.keyboard.press('Control+h');
  await expect(work).toBeFocused();
});

test('with Vim on, j and k step through every day, someday and Completed, from quick capture and back', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, { todos: spread });
  await page.evaluate('window.vimMode(true)');
  await expect(page.getByText('Nothing due today.')).toBeVisible();

  const row = (title: string) => page.locator('.todo-row', { hasText: title });
  const completed = page.getByRole('button', { name: /^Completed/ });

  await capture(page).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(capture(page)).toBeFocused();
  await expect(capture(page)).toHaveAttribute('data-vim', 'normal');
  await page.keyboard.press('Control+j');
  await expect(row('First on the 14th')).toBeFocused();

  for (const title of ['Second on the 14th', 'On the 15th', 'Someday']) {
    await page.keyboard.press('j');
    await expect(row(title)).toBeFocused();
  }

  await page.keyboard.press('j');
  await expect(completed).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('j');
  await expect(row('Done already')).toBeFocused();
  await page.keyboard.press('k');
  await expect(completed).toBeFocused();
  await typeSequence(page, 'gg');
  await expect(row('First on the 14th')).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(capture(page)).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(searchButton(page)).toBeFocused();
});

const written = {
  ...todo,
  title: 'Fix the login loop',
  notes: 'People land back on **/login**.',
  ticket: 'TEST-5394',
  ownerWrote: true as const,
};

const plain = {
  ...todo,
  id: 'todo-12345678-1234-4234-8234-123456789acf',
  title: 'Find a backup schedule',
  notes: '',
};

test('Start on a row is one press from the keyboard, and opens the chat it makes', async ({
  page,
  openFixture,
}) => {
  const backend = todosBackend({ todos: [plain] });

  await fakeBackend(page, backend.handleRequest);
  await openFixture(new URL('./Todos.fixture.tsx', import.meta.url));

  const start = page.getByRole('button', { name: 'Start chat' });

  await page.locator('.todo-row').first().focus();

  for (
    let step = 0;
    step < 4 && !(await start.evaluate((el) => el === document.activeElement));
    step++
  ) {
    await page.keyboard.press('ArrowRight');
  }

  await expect(start).toBeFocused();
  await settled(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('.app-shell')).toHaveAttribute(
    'data-location',
    '/chat/chat-77777777-1234-4234-8234-123456789abc',
  );
  expect(backend.requests.map(({ path }) => path)).toEqual([`/api/todos/${plain.id}/start`]);
});

test("a refused Start is reached by the row's arrow keys, read with its reason, and Enter does nothing", async ({
  page,
  openFixture,
}) => {
  const backend = todosBackend({ todos: [{ ...plain, project: '/repos/gone' }] });

  await fakeBackend(page, backend.handleRequest);
  await openFixture(new URL('./Todos.fixture.tsx', import.meta.url));

  const start = page.getByRole('button', { name: 'Start in gone' });

  await page.locator('.todo-row').first().focus();

  for (
    let step = 0;
    step < 4 && !(await start.evaluate((el) => el === document.activeElement));
    step++
  ) {
    await page.keyboard.press('ArrowRight');
  }

  await expect(start).toBeFocused();
  await expect(start).toHaveAttribute('aria-disabled', 'true');
  await expect(start).toHaveAccessibleDescription(
    /^This todo's project isn't a project here\. Choose another project\.$/,
  );
  await page.keyboard.press('Enter');
  await expect(start).toBeFocused();
  expect(backend.requests).toEqual([]);
});

test('with Vim on, j steps the rows with their Start, and l reaches Start for Enter to press', async ({
  page,
  openFixture,
}) => {
  const backend = todosBackend({ todos: [plain, { ...written, ticket: undefined }] });

  await fakeBackend(page, backend.handleRequest);
  await openFixture(new URL('./Todos.fixture.tsx', import.meta.url));
  await page.evaluate('window.vimMode(true)');

  const rows = page.locator('.todo-row');

  await expect(rows).toHaveCount(2);
  await rows.first().focus();
  await typeSequence(page, 'j');
  await expect(rows.nth(1)).toBeFocused();
  await typeSequence(page, 'k');
  await expect(rows.first()).toBeFocused();

  const start = rows.first().getByRole('button', { name: 'Start chat' });

  for (
    let step = 0;
    step < 4 && !(await start.evaluate((el) => el === document.activeElement));
    step++
  ) {
    await typeSequence(page, 'l');
  }

  await expect(start).toBeFocused();
  await settled(page);
  await page.keyboard.press('Enter');
  await expect
    .poll(() => backend.requests.map(({ path }) => path))
    .toEqual([`/api/todos/${plain.id}/start`]);
});

test('details open on Preview for text already there, and Write offers @ mentions', async ({
  page,
  openFixture,
}) => {
  const backend = todosBackend({ todos: [written] });

  await fakeBackend(page, backend.handleRequest);
  await openFixture(new URL('./Todos.fixture.tsx', import.meta.url), {
    search: `?todo=${written.id}`,
  });

  const dialog = page.locator('.item-modal');

  await expect(dialog.getByRole('tab', { name: 'Preview' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(dialog.locator('.markdown-editor-preview strong')).toHaveText('/login');
  await expect(dialog.getByRole('button', { name: 'Start TEST-5394' })).toBeVisible();
  await dialog.getByRole('tab', { name: 'Write' }).click();

  const text = dialog.getByRole('textbox', { name: 'Notes' });

  await text.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' Then @defa');

  const mentions = page.getByRole('listbox', { name: 'Mentions' });

  await expect(mentions.getByRole('option')).toHaveText(['Default workflow']);
  await page.keyboard.press('Enter');
  await expect(text).toContainText('Then @workflow:default');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  expect(backend.requests).toHaveLength(1);
  expect(backend.requests[0]?.body).toMatchObject({
    notes: 'People land back on **/login**. Then @workflow:default ',
  });
});

test("the notes' Focus sits apart from the dialog's, covers it, and the save key saves the todo there", async ({
  page,
  openFixture,
}) => {
  const backend = todosBackend({ todos: [written] });

  await fakeBackend(page, backend.handleRequest);
  await openFixture(new URL('./Todos.fixture.tsx', import.meta.url), {
    search: `?todo=${written.id}`,
  });

  const dialog = page.locator('.item-modal');
  const mine = dialog.getByRole('button', { name: 'Focus todo', exact: true });
  const notes = dialog.getByRole('button', { name: 'Focus', exact: true });
  const [a, b] = await Promise.all([mine.boundingBox(), notes.boundingBox()]);

  expect(a && b).toBeTruthy();
  expect(
    a &&
      b &&
      (a.x + a.width <= b.x ||
        b.x + b.width <= a.x ||
        a.y + a.height <= b.y ||
        b.y + b.height <= a.y),
  ).toBe(true);
  await notes.click();

  const sheet = page.locator('.markdown-focus-dialog');

  await expect(sheet).toBeVisible();
  expect(
    await sheet.evaluate(
      (element) =>
        element ===
        document
          .elementFromPoint(innerWidth / 2, innerHeight / 2)
          ?.closest('.markdown-focus-dialog'),
    ),
  ).toBe(true);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.markdown-editor-preview strong')).toHaveText('/login');

  await notes.click();
  await sheet.getByRole('tab', { name: 'Write' }).click();
  await sheet.getByRole('textbox', { name: 'Notes' }).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' Done.');
  await expect(sheet.getByRole('button', { name: 'Save' })).toBeVisible();
  await page.keyboard.press('ControlOrMeta+s');
  await expect(dialog).toBeHidden();
  expect(backend.requests).toHaveLength(1);
  expect(backend.requests[0]?.body).toMatchObject({
    notes: 'People land back on **/login**. Done.',
  });
});

test('with Vim on, Esc in the notes closes the @ list, then leaves insert, and keeps the dialog', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, { todos: [written] });
  await page.evaluate('window.vimMode(true)');
  await page.locator('.todo-row').first().click();

  const dialog = page.locator('.item-modal');

  await dialog.getByRole('tab', { name: 'Write' }).click();
  await dialog.getByRole('textbox', { name: 'Notes' }).click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' @defa');
  await expect(page.getByRole('listbox', { name: 'Mentions' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox', { name: 'Mentions' })).toBeHidden();
  await expect(dialog.locator('.markdown-editor')).toHaveAttribute('data-vim', 'insert');
  await page.keyboard.press('Escape');
  await expect(dialog.locator('.markdown-editor[data-vim="normal"]')).toHaveCount(1);
  await expect(dialog).toBeVisible();
});

test('with Vim on, the details panes work in Focus as at the default size, and Esc closes from Focus', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, { todos: [written] });
  await page.evaluate('window.vimMode(true)');
  await page.locator('.todo-row').first().click();

  const dialog = page.locator('.item-modal');
  const focus = dialog.getByRole('button', { name: 'Focus todo' });

  for (const name of ['Focus todo', 'Exit focus todo']) {
    const toggle = dialog.getByRole('button', { name });

    await toggle.focus();
    await page.keyboard.press('Control+j');
    await expect(dialog.locator('.form-modal-body :focus')).toBeAttached();
    await page.keyboard.press('Control+k');
    await expect(dialog.locator('.form-modal-header :focus')).toBeAttached();
    await toggle.focus();
    await page.keyboard.press('Enter');
  }

  await expect(focus).toBeVisible();
  await focus.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveClass(/todo-modal-focus/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('a new pick of a ticket replaces the one linked, and its chip removes it', async ({
  page,
  openFixture,
}) => {
  const backend = todosBackend({ todos: [written] });

  await fakeBackend(page, backend.handleRequest);
  await openFixture(new URL('./Todos.fixture.tsx', import.meta.url), {
    search: `?todo=${written.id}`,
  });

  const dialog = page.locator('.item-modal');

  await dialog.getByRole('button', { name: /^Link an event/ }).click();
  await page.getByRole('searchbox', { name: /^Search events/ }).fill('TEST-77');
  await page
    .getByRole('menuitemradio', { name: /TEST-77/ })
    .first()
    .click();
  await page.getByRole('searchbox', { name: /^Search events/ }).fill('');
  await page.keyboard.press('Escape');
  await expect(page.locator('.link-picker-popover')).toHaveCount(0);

  const links = dialog.getByRole('group', { name: 'Linked to this todo' });

  await expect(links.getByRole('button', { name: /^Remove link to TEST/ })).toHaveCount(1);
  await expect(dialog.getByRole('button', { name: 'Start TEST-77' })).toBeVisible();
  await links.getByRole('button', { name: 'Remove link to TEST-77' }).click();
  await expect(dialog.getByRole('button', { name: 'Start chat' })).toBeVisible();
  expect(backend.requests).toEqual([]);
});

const capture = (page: Page) => page.locator('input[aria-label="Add a todo"]');

const captureMode = (page: Page) => page.locator('.todo-capture .vim-mode');

const CreatedTodoSchema = z.object({ title: z.string() });

const created = (requests: readonly { path: string; body: unknown }[]) =>
  requests.flatMap(({ path, body }) => {
    const parsed = CreatedTodoSchema.safeParse(body);

    return path === '/api/todos' && parsed.success ? [parsed.data.title] : [];
  });

test('with Vim on, quick capture has insert and normal modes, and pane keys leave from normal', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await page.evaluate('window.vimMode(true)');
  await searchButton(page).focus();
  await page.keyboard.press('Control+j');
  await expect(capture(page)).toBeFocused();
  await expect(capture(page)).toHaveAttribute('data-vim', 'normal');
  await expect(captureMode(page)).toHaveText('NORMAL');

  await page.keyboard.press('i');
  await expect(captureMode(page)).toHaveText('INSERT');
  await page.keyboard.type('Buy milk');
  await expect(capture(page)).toHaveValue('Buy milk');
  // Insert mode types; macOS's own Ctrl+K is an editing key there.
  await page.keyboard.press('Escape');
  await expect(capture(page)).toHaveAttribute('data-vim', 'normal');
  await expect(captureMode(page)).toHaveText('NORMAL');
  await page.keyboard.press('Control+k');
  await expect(searchButton(page)).toBeFocused();
  await expect(capture(page)).toHaveValue('Buy milk');

  await page.keyboard.press('Control+j');
  await expect(capture(page)).toHaveAttribute('data-vim', 'normal');
  await page.keyboard.type('0dwAtea');
  await expect(capture(page)).toHaveValue('milktea');
  await expect(capture(page)).toHaveAttribute('data-vim', 'insert');
  await page.keyboard.type('jj');
  await expect(capture(page)).toHaveAttribute('data-vim', 'normal');
  await expect(capture(page)).toHaveValue('milktea');
  await page.keyboard.press('Control+k');
  await expect(searchButton(page)).toBeFocused();
});

const captureLooks = (page: Page) =>
  page.evaluate(() => {
    const input = document.querySelector('input[aria-label="Add a todo"]');
    const badge = document.querySelector('.todo-capture .vim-mode');
    const form = document.querySelector('.todo-capture-form');

    if (!(input instanceof HTMLInputElement) || !badge || !form) {
      throw new Error('No quick capture.');
    }

    const field = input.getBoundingClientRect();
    const mode = badge.getBoundingClientRect();
    const ring = getComputedStyle(form);

    return {
      selection: [input.selectionStart, input.selectionEnd],
      ringMatchesBadge:
        ring.outlineStyle !== 'none' && ring.outlineColor === getComputedStyle(badge).color,
      textGap: Math.round(
        mode.left - (field.right - Number.parseFloat(getComputedStyle(input).paddingRight)),
      ),
      centred: Math.abs(mode.top + mode.height / 2 - (field.top + field.height / 2)) < 1,
    };
  });

test('with Vim on, quick capture selects in visual mode, and its ring takes each mode’s color', async ({
  page,
  openFixture,
}) => {
  // oxlint-disable-next-line visor/comments -- headless Chrome refuses clipboard writes
  // A headless page can't write the clipboard, so the page keeps what a yank wrote.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) => {
          document.body.dataset.copied = text;
        },
      },
    });
  });
  await open(page, openFixture);
  await page.evaluate('window.vimMode(true)');
  await capture(page).click();
  await page.keyboard.type('one two three');
  await expect(captureMode(page)).toHaveText('INSERT');
  expect(await captureLooks(page)).toMatchObject({
    ringMatchesBadge: true,
    textGap: 12,
    centred: true,
  });

  await page.keyboard.press('Escape');
  await typeSequence(page, '0wve');
  await expect(captureMode(page)).toHaveText('VISUAL');
  expect(await captureLooks(page)).toMatchObject({ selection: [4, 7], ringMatchesBadge: true });
  await typeSequence(page, 'y');
  await expect(captureMode(page)).toHaveText('NORMAL');
  await expect.poll(() => page.evaluate(() => document.body.dataset.copied)).toBe('two');
  expect(await captureLooks(page)).toMatchObject({ selection: [4, 5], ringMatchesBadge: true });

  await typeSequence(page, 'V');
  await expect(captureMode(page)).toHaveText('V-LINE');
  expect(await captureLooks(page)).toMatchObject({ selection: [0, 13], ringMatchesBadge: true });
  await page.keyboard.press('Escape');
  await expect(captureMode(page)).toHaveText('NORMAL');
  await expect(capture(page)).toBeFocused();

  await typeSequence(page, 'v2lohd');
  await expect(capture(page)).toHaveValue('one three');
  await typeSequence(page, 'vec');
  await expect(captureMode(page)).toHaveText('INSERT');
  await page.keyboard.type('X');
  await expect(capture(page)).toHaveValue('oneX');
});

test('with Vim on, Enter adds the todo from either mode, and the next one types', async ({
  page,
  openFixture,
}) => {
  const backend = todosBackend();

  await fakeBackend(page, backend.handleRequest);
  await openFixture(new URL('./Todos.fixture.tsx', import.meta.url));
  await page.evaluate('window.vimMode(true)');

  await capture(page).click();
  await expect(capture(page)).toHaveAttribute('data-vim', 'insert');
  await page.keyboard.type('From insert');
  await page.keyboard.press('Enter');
  await expect.poll(() => created(backend.requests)).toEqual(['From insert']);
  await expect(capture(page)).toHaveValue('');

  await page.keyboard.type('From normal');
  await page.keyboard.press('Escape');
  await expect(capture(page)).toHaveAttribute('data-vim', 'normal');
  await page.keyboard.press('Enter');
  await expect.poll(() => created(backend.requests)).toEqual(['From insert', 'From normal']);
  await expect(capture(page)).toHaveValue('');
  await expect(capture(page)).toHaveAttribute('data-vim', 'insert');
  await page.keyboard.type('Next');
  await expect(capture(page)).toHaveValue('Next');
});

test('with Vim off, quick capture types every key and Esc leaves the text', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture);
  await capture(page).click();
  await page.keyboard.type('jj kk');
  await page.keyboard.press('Escape');
  await page.keyboard.type('!');
  await expect(capture(page)).toHaveValue('jj kk!');
  await expect(capture(page)).not.toHaveAttribute('data-vim');
  await expect(captureMode(page)).toHaveCount(0);
});

const listBoxes = (page: Page) =>
  page.evaluate(() =>
    ['.todos-list', '.todos-list > .todo-group', '.todos-empty', '.todo-row'].map((selector) =>
      [...document.querySelectorAll(selector)].map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();

        return [left, top, width, height].map(Math.round);
      }),
    ),
  );

// Within a pixel, as a row's remembered height is rounded.
const expectSameBoxes = (loaded: number[][][], loading: number[][][]) => {
  expect(loaded.map((boxes) => boxes.length)).toEqual(loading.map((boxes) => boxes.length));

  const loadingValues = loading.flat().flat();

  expect(
    loaded
      .flat()
      .flat()
      .every((value, index) => Math.abs(value - (loadingValues[index] ?? 0)) <= 1),
  ).toBe(true);
};

const overdue = {
  ...todo,
  id: 'todo-12345678-1234-4234-8234-123456789ac1',
  title: 'Renew the passport before the summer trip, and book the photos first',
  dueAt: '2026-01-01T09:00:00.000Z',
  timeZone: 'UTC',
};

const loaded = (page: Page) => expect(page.locator('[aria-busy]')).toHaveCount(0);

const reopenHeld = async (
  page: Page,
  openFixture: (entry: URL) => Promise<void>,
  seed: TodosSeed,
  held: Promise<void>,
) => {
  await fakeBackend(page, todosBackend(seed).handleRequest);
  await openFixture(new URL('./Todos.fixture.tsx', import.meta.url));
  await loaded(page);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('visor:todos:outline')))
    .not.toBeNull();
  await fakeBackend(page, todosBackend({ ...seed, held }).handleRequest);
  await page.reload();
  await expect(page.getByRole('status', { name: 'Loading todos' })).toBeAttached();
};

for (const [width, isMobile] of [
  [390, true],
  [1280, false],
] as const) {
  test.describe(`loading at ${width}px`, () => {
    test.use({ viewport: { width, height: 844 }, isMobile });

    test('holds every group and row where the list last had them, then swaps without a shift', async ({
      page,
      openFixture,
    }) => {
      const { promise: held, resolve: release } = Promise.withResolvers<void>();

      try {
        await reopenHeld(page, openFixture, { todos: [overdue, ...spread] }, held);

        const loading = await listBoxes(page);

        expect(loading[3]).toHaveLength(5);
        await expect(page.getByText(/Nothing/)).toHaveCount(0);
        release();
        await loaded(page);
        await expect(page.locator('.todo-row')).toHaveCount(5);
        expectSameBoxes(await listBoxes(page), loading);
      } finally {
        release();
      }
    });

    test('an empty list waits in place without saying so, then says it', async ({
      page,
      openFixture,
    }) => {
      const { promise: held, resolve: release } = Promise.withResolvers<void>();

      try {
        await reopenHeld(page, openFixture, { todos: [] }, held);

        const loading = await listBoxes(page);

        await expect(page.getByText(/Nothing/)).toHaveCount(0);
        release();
        await expect(page.getByText('Nothing to do yet. Add a todo above.')).toBeVisible();
        expectSameBoxes(await listBoxes(page), loading);
      } finally {
        release();
      }
    });
  });
}

test('the first time, the list shows a usual day of bones and no empty state until it lands', async ({
  page,
  openFixture,
}) => {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();

  try {
    await fakeBackend(page, todosBackend({ todos: [overdue], held }).handleRequest);
    await openFixture(new URL('./Todos.fixture.tsx', import.meta.url));
    await expect(page.getByRole('status', { name: 'Loading todos' })).toBeAttached();
    await expect(page.locator('.todo-row')).toHaveCount(3);
    await expect(page.getByText(/Nothing/)).toHaveCount(0);

    const [, [today] = []] = await listBoxes(page);

    release();
    await expect(page.locator('.todo-row')).toHaveCount(1);
    expect((await listBoxes(page))[1]?.[0]?.slice(0, 3)).toEqual(today?.slice(0, 3));
  } finally {
    release();
  }
});

const SITE = '/repos/site';
const VISOR = '/repos/visor';

const backlogItem = (letter: string, extra: Partial<typeof todo>) => ({
  ...todo,
  id: `todo-${letter.repeat(8)}-1234-4234-8234-123456789abc`,
  notes: '',
  ...extra,
});

const backlog: TodosSeed = {
  todos: [
    backlogItem('a', { title: 'Split the bundle', project: VISOR }),
    backlogItem('b', { title: 'Write the launch post', project: SITE }),
    backlogItem('c', { title: 'Fix the login loop', ticket: 'TEST-5394' }),
    backlogItem('d', { title: 'Water the plants', notes: 'The fern too' }),
    backlogItem('e', { title: 'Find a backup schedule' }),
  ],
  dashboard: {
    projects: [
      { path: VISOR, name: 'visor' },
      { path: SITE, name: 'site' },
    ],
  },
  settings: { jiraProjects: { TEST: [VISOR] } },
  work: {
    [backlogItem('a', {}).id]: { state: 'in-progress', key: 'chat-1' },
    [backlogItem('c', {}).id]: { state: 'needs-you', key: 'TEST-5394' },
    [backlogItem('e', {}).id]: { state: 'finished', key: 'chat-2' },
  },
};

const headings = (page: Page) => page.locator('.todos-list .todo-group h2 .todo-group-name');

const option = (page: Page, name: string) =>
  page.getByRole('menuitemcheckbox', { name: new RegExp(`^${name}`) });

test("the open search types at the sidebar search's size", async ({ page, openFixture }) => {
  await open(page, openFixture);
  await searchButton(page).click();
  await expect(search(page)).toBeVisible();

  const text = (selector: string) =>
    page.locator(selector).evaluate((input) => {
      const style = getComputedStyle(input);

      return [style.fontSize, style.lineHeight];
    });

  // The sidebar isn't in this fixture; its field reads the same base rule, at --text-md.
  expect(await text('.todo-filters .search-field input')).toEqual(['16px', '24px']);
});

test('the search and filter buttons work from the keyboard, and the list follows', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, backlog);

  const rows = page.locator('.todo-row');

  await rows.first().focus();
  await page.keyboard.press('ControlOrMeta+f');
  await expect(search(page)).toBeFocused();
  await page.keyboard.type('FERN');
  await expect(rows).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(rows).toHaveCount(5);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(filterButton(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(option(page, 'Not started')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(option(page, 'Not started')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(filterButton(page)).toBeFocused();
  await expect(filterButton(page)).toHaveAttribute('data-active', 'true');
  await expect(page.locator('.todos-hidden')).toHaveText(/^3 open todos hidden by filters\./);

  const when = page.getByRole('radio', { name: 'When' });

  await capture(page).focus();

  for (
    let step = 0;
    step < 2 && !(await when.evaluate((radio) => radio === document.activeElement));
    step += 1
  ) {
    await page.keyboard.press('Tab');
  }

  await expect(when).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Project' })).toBeChecked();
  await expect(headings(page)).toHaveText(['site', 'No project']);
});

test('with Vim on, the search and filter buttons are a pane above quick capture, a row', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, backlog);
  await page.evaluate('window.vimMode(true)');
  await capture(page).focus();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await expect(searchButton(page)).toBeFocused();
  await page.keyboard.press('l');
  await expect(filterButton(page)).toBeFocused();
  await page.keyboard.press('h');
  await expect(searchButton(page)).toBeFocused();
  await page.keyboard.press('Control+j');
  await expect(capture(page)).toBeFocused();
  await page.keyboard.press('Control+j');
  await expect(page.locator('.todo-row').first()).toBeFocused();
  await page.keyboard.press('j');
  await expect(page.locator('.todo-row').nth(1)).toBeFocused();
  await page.keyboard.press('Control+k');
  await page.keyboard.press('Control+k');
  await expect(page.locator('.todo-filters :focus')).toBeAttached();
});

test('a filtered view reloads to the same view, from its address or, without one, from the last', async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, todosBackend(backlog).handleRequest);
  await openFixture(new URL('./Todos.fixture.tsx', import.meta.url), {
    search: '?group=project&state=needs-you',
  });
  await expect(headings(page)).toHaveText(['visor']);
  await page.reload();
  await expect(headings(page)).toHaveText(['visor']);
  await expect(filterButton(page)).toHaveAttribute('aria-label', 'Filter todos: Needs you');
  await expect(page.getByRole('radio', { name: 'Project' })).toBeChecked();

  await openFixture(new URL('./Todos.fixture.tsx', import.meta.url));
  await expect(filterButton(page)).toHaveAttribute('aria-label', 'Filter todos: Needs you');
  await filterButton(page).click();
  await option(page, 'Needs you').click();
  await option(page, 'General').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.todo-row')).toHaveCount(2);
  await page.reload();
  await expect(page.locator('.todo-row')).toHaveCount(2);
  await expect(filterButton(page)).toHaveAttribute('aria-label', 'Filter todos: General');
  await expect(headings(page)).toHaveText(['No project']);
});

test.describe('the title row on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('keeps the page from scrolling sideways, every control a 44px target', async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture, backlog);
    await expect(filterButton(page)).toBeVisible();
    expect(
      await page.evaluate(() => {
        const controls = [
          ...document.querySelectorAll('.todos-heading :is(.segment, .icon-button)'),
        ];

        return {
          page: document.documentElement.scrollWidth <= window.innerWidth,
          short: controls.filter((control) => control.getBoundingClientRect().height < 44).length,
          controls: controls.length,
        };
      }),
    ).toEqual({ page: true, short: 0, controls: 5 });
  });
});
