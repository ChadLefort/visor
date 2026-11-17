import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Page } from '@playwright/test';
import { BUILT_IN_THEMES } from '@visor/shared/appearance/themes';
import { expect, fakeBackend, test as base } from '@visor/testing/browser.fixture';
import { themeCss } from '@visor/ui/themes/css';
import { z } from 'zod';

import {
  loadAgentCatalog,
  mentionAgentDefinitions,
} from '@/server/workflow/subagents/agent-catalog';

// Stays in a browser: mentions complete inside the CodeMirror composer, with touch scrolling,
// geometry and computed colors.

const REVIEWER_ICON = '\uf002';

const AGENTS = [
  ['Shop-Backend', 'Build and maintain the shop APIs', 'blue', '\uf1c0'],
  ['Shop-Explore', 'Explore the codebase and explain what you find', 'cyan', '\uf002'],
  ['Shop-Frontend', 'Build the shop web interface', 'green', '\uf108'],
  ['Shop-Reviewer', 'Review changes for correctness and maintainability', 'purple', '\uf00e'],
];

// Global and project subagent definitions on disk, as the agent catalog reads them.
const writeAgents = async (root: string) => {
  const globalDirectory = join(root, 'global');
  const projectDirectory = join(root, 'project', '.pi', 'agents');

  await mkdir(globalDirectory);
  await mkdir(projectDirectory, { recursive: true });
  await writeFile(
    join(globalDirectory, 'Coder.md'),
    '---\ndescription: Implement changes\n---\nCode.',
  );
  await writeFile(
    join(globalDirectory, 'Reviewer.md'),
    '---\ndescription: Review changes\ncolor: orange\nicon: "\\uf002"\n---\nReview.',
  );
  await writeFile(
    join(projectDirectory, 'Project.md'),
    '---\ndescription: Project checks\n---\nCheck.',
  );

  for (const [name, description, color, icon] of AGENTS)
    await writeFile(
      join(projectDirectory, `${name}.md`),
      `---\ndescription: ${description}\ncolor: ${color}\nicon: "${icon}"\n---\nHelp.`,
    );

  return globalDirectory;
};

/**
 * Opens the mentions fixture on subagent definitions written for the test, with the composer
 * focused, and removes them after.
 */
const test = base.extend<{ openMentions: () => Promise<void> }>({
  openMentions: async ({ page, openFixture }, use) => {
    const root = await mkdtemp(join(tmpdir(), 'pi-mention-browser-'));

    try {
      const globalDirectory = await writeAgents(root);

      await use(async () => {
        await fakeBackend(page, async (request) => {
          if (new URL(request.url).pathname.endsWith('/agent-definitions'))
            return Response.json(
              mentionAgentDefinitions(
                await loadAgentCatalog(
                  { workspace: join(root, 'project') },
                  { agentsRoot: globalDirectory, profileAgents: join(root, 'profile') },
                ),
              ),
            );
        });
        await openFixture(new URL('./Mentions.fixture.tsx', import.meta.url));
        await page.locator('.cm-content').focus();
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
});

const content = (page: Page) => page.locator('.cm-content');

const menu = (page: Page) => page.locator('[aria-label="Mentions"]');

// Each option's chip, named as its hover text says.
const optionChips = (page: Page) => menu(page).locator('[role=option] .inline-mention');

const options = (page: Page) =>
  optionChips(page).evaluateAll((chips) => chips.map((chip) => chip.getAttribute('title')));

const waitForOption = (page: Page, title: string) =>
  expect(optionChips(page).and(page.locator(`[title="${title}"]`))).toBeAttached();

const chips = (page: Page, scope: string) =>
  page
    .locator(`${scope} .inline-mention`)
    .evaluateAll((elements) =>
      elements.map((chip) => [chip.getAttribute('data-mention'), chip.textContent]),
    );

const dataset = (page: Page, name: string) =>
  page.evaluate((key) => document.body.dataset[key], name);

const sentSchema = z.looseObject({
  content: z.string().optional(),
  agent: z.unknown().optional(),
  mentions: z.unknown().optional(),
});

const sent = async (page: Page) =>
  sentSchema.parse(JSON.parse((await dataset(page, 'sent')) ?? 'null'));

const untilSent = (page: Page) => expect.poll(() => dataset(page, 'sent')).toBeTruthy();

// Tower's badge as the instance switcher draws it: the color and icon set for it in Settings.
const badge = (page: Page, scope: string) =>
  page.locator(`${scope} [data-mention="instance"] .instance-badge`).evaluate((element) => ({
    color: element instanceof HTMLElement ? element.style.background : '',
    server: Boolean(element.querySelector('svg.lucide-server')),
  }));

// A subagent chip's color and glyph: its icon, or the robot when it has none.
const identity = (page: Page, selector: string) =>
  page.locator(selector).evaluate((chip) => ({
    agent: chip.classList.contains('agent-identity'),
    color: chip.getAttribute('data-color'),
    glyph: chip.querySelector('.agent-glyph svg.lucide-bot')
      ? 'bot'
      : chip.querySelector('.agent-glyph')?.textContent,
  }));

const TOWER_BADGE = { color: 'rgb(78, 201, 176)', server: true };

const pickChips = async (page: Page) => {
  await page.keyboard.insertText('@tow');
  await waitForOption(page, 'Tower, a linked instance');
  expect(await content(page).getAttribute('aria-controls')).toBe(
    await menu(page).getAttribute('id'),
  );
  await page.keyboard.press('Enter');
  await expect(page.locator('.cm-content [data-mention="instance"]')).toBeAttached();
  expect(await badge(page, '.cm-content')).toEqual(TOWER_BADGE);

  // A model leaves the menu on its thinking levels, starting with keeping the current one.
  await page.keyboard.insertText('use @opus');
  await waitForOption(page, 'Claude Opus 5.5');
  await page.keyboard.press('Enter');
  await waitForOption(page, 'Claude Opus 5.5, high thinking');
  expect(await options(page)).toEqual([
    'Claude Opus 5.5',
    'Claude Opus 5.5, off thinking',
    'Claude Opus 5.5, low thinking',
    'Claude Opus 5.5, medium thinking',
    'Claude Opus 5.5, high thinking',
  ]);

  for (let step = 0; step < 4; step++) await page.keyboard.press('ArrowDown');

  await page.keyboard.press('Enter');
  await expect(page.locator('.cm-content [data-mention="model"]')).toBeAttached();

  await page.keyboard.insertText('to run the audit from @app');
  await waitForOption(page, 'src/app.ts');
  await page.keyboard.press('Tab');
  await expect(page.locator('.cm-content [data-mention="file"]')).toBeAttached();
  expect(await chips(page, '.cm-content')).toEqual([
    ['instance', 'Tower'],
    ['model', 'Claude Opus 5.5high'],
    ['file', 'src/app.ts'],
  ]);
  await expect(menu(page)).toHaveCount(0);
};

// The next message, once the last one has left the composer. The box empties as a message goes,
// so wait for the send itself to finish.
const next = async (page: Page, text: string) => {
  await expect(page.locator('[aria-label="Sending message"]')).toHaveCount(0);
  await expect(page.locator('.cm-content [data-mention]')).toHaveCount(0);
  await page.evaluate(() => {
    delete document.body.dataset.sent;
  });
  await page.keyboard.insertText(text);
};

const sendModels = async (page: Page) => {
  // A model the message starts with switches the conversation.
  await next(page, '@opus:lo');
  await waitForOption(page, 'Claude Opus 5.5, low thinking');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('review it');
  await page.keyboard.press('Enter');
  await untilSent(page);
  expect(await sent(page)).toMatchObject({
    content: '@anthropic/claude-opus-5-5:low review it',
    agent: { provider: 'anthropic', modelId: 'claude-opus-5-5', thinkingLevel: 'low' },
  });

  // One anywhere else is named for the agent, as for its subagents.
  await next(page, 'Use @opus:hi');
  await waitForOption(page, 'Claude Opus 5.5, high thinking');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('subagents for it');
  await page.keyboard.press('Enter');
  await untilSent(page);
  expect((await sent(page)).agent).toBeUndefined();
  expect((await sent(page)).mentions).toEqual({
    models: [
      {
        provider: 'anthropic',
        modelId: 'claude-opus-5-5',
        thinkingLevel: 'high',
        name: 'Claude Opus 5.5',
      },
    ],
    agents: [],
  });
};

const sendToSubagent = async (page: Page) => {
  // A subagent the message starts with gets it, working ones listed first.
  await next(page, '@rev');
  await waitForOption(page, 'Reviewer, working');
  await page.keyboard.press('Enter');
  await expect(page.locator('.cm-content [data-mention="agent"]')).toBeAttached();
  await page.keyboard.insertText('look again at the tests');
  await page.keyboard.press('Enter');
  await expect.poll(() => dataset(page, 'steered')).toBeTruthy();
  expect(JSON.parse((await dataset(page, 'steered')) ?? 'null')).toMatchObject({
    content: 'look again at the tests',
  });
};

const TRANSCRIPT = '[aria-label="Transcript"]';

const checkTranscriptChips = async (page: Page) => {
  await expect(page.locator(`${TRANSCRIPT} [data-mention="file"]`)).toBeAttached();
  expect(await badge(page, TRANSCRIPT)).toEqual(TOWER_BADGE);
  expect(await chips(page, TRANSCRIPT)).toEqual([
    ['model', 'Claude Opus 5.5high'],
    ['model', 'Claude Opus 5.5high'],
    ['instance', 'Tower'],
    ['model', 'Claude Opus 5.5high'],
    ['file', 'src/app.ts'],
    ['model', 'DeepSeek-V4.1-Flash[1m]'],
    ['definition', `${REVIEWER_ICON}Reviewer`],
    ['new-agent', 'New subagent'],
  ]);
  expect(await identity(page, `${TRANSCRIPT} [data-mention="definition"]`)).toEqual({
    agent: true,
    color: 'orange',
    glyph: REVIEWER_ICON,
  });
  expect(await identity(page, `${TRANSCRIPT} [data-mention="new-agent"]`)).toEqual({
    agent: true,
    color: null,
    glyph: 'bot',
  });
  await expect(page.locator(TRANSCRIPT)).not.toContainText('Attached file context');
};

const checkHandOffs = async (page: Page) => {
  // The switch, the chat Visor started on Tower, and the one Mac couldn't, with its retries.
  await expect(page.locator('.switch-note')).toHaveText('Switched to Claude Opus 5.5high');
  await expect(page.locator('[aria-label="Open Run the migration audit on Tower"]')).toBeAttached();
  await expect(page.locator('.hand-off-failed')).toContainText(
    "Couldn't start on M Mac: anthropic/claude-opus-5-5 isn't signed in on this instance.",
  );
  await page
    .locator('.hand-off-failed button')
    .filter({ hasText: /^Use Mac's default model$/ })
    .click();
  await expect.poll(() => dataset(page, 'retried')).toBeTruthy();
  expect(JSON.parse((await dataset(page, 'retried')) ?? 'null')).toEqual({
    id: 'request-1-1',
    withoutModel: true,
  });
};

// A started chat's card keeps inside its message: the instance's name stays on one line and a long
// title gives way with an ellipsis, so the conversation never scrolls sideways.
const checkStartedCards = async (page: Page) => {
  const card = page.locator('[aria-label^="Open Audit the staging migrations"]');

  await expect(card).toContainText('Continued on');
  expect(
    await card.evaluate((element) => {
      const message = element.closest('.message-text')?.getBoundingClientRect();
      const name = element.querySelector('.started-chat-instance')?.getBoundingClientRect();
      const title = element.querySelector('.started-chat-title');
      const line = element.querySelector('.started-chat-on')?.getBoundingClientRect();

      return {
        inside: !!message && element.getBoundingClientRect().right <= message.right + 1,
        oneLine: !!name && !!line && name.height <= line.height + 1,
        ellipsis:
          !!title &&
          title.scrollWidth > title.clientWidth &&
          getComputedStyle(title).textOverflow === 'ellipsis',
        scrolls: document.documentElement.scrollWidth > window.innerWidth,
      };
    }),
  ).toEqual({ inside: true, oneLine: true, ellipsis: true, scrolls: false });
};

for (const viewport of [
  { width: 1280, height: 900 },
  { width: 390, height: 844 },
])
  test.describe(`at ${viewport.width}px`, () => {
    test.use({ viewport, isMobile: viewport.width < 760 });

    test(`mentions an instance, a model at a thinking level and a file as chips at ${viewport.width}px`, async ({
      page,
      openMentions,
    }) => {
      await openMentions();
      await pickChips(page);
      await page.keyboard.press('Enter');
      await untilSent(page);

      // Visor hands it to the instance as it's sent, with the model; nothing switches here.
      expect(await sent(page)).toMatchObject({
        content: '@tower use @anthropic/claude-opus-5-5:high to run the audit from @src/app.ts',
        fileMentions: [{ folder: '/project-a', path: 'src/app.ts' }],
        handOff: {
          instances: ['https://visor-tower.example.test'],
          model: { provider: 'anthropic', modelId: 'claude-opus-5-5', thinkingLevel: 'high' },
          // Tower gets the words, without mentions its agent would act on again.
          prompt: 'use Claude Opus 5.5 (high thinking) to run the audit from src/app.ts',
        },
      });
      expect((await sent(page)).agent).toBeUndefined();
      await sendModels(page);
      await sendToSubagent(page);
    });

    test(`a sent message shows its mentions as chips and the chat Visor started at ${viewport.width}px`, async ({
      page,
      openMentions,
    }) => {
      await openMentions();
      await checkTranscriptChips(page);

      // The file opens by keyboard, and its whole path shows on focus.
      await page.locator('a[aria-label="Open src/app.ts"]').focus();
      await expect(page.locator(':focus')).toHaveAttribute('aria-label', 'Open src/app.ts');
      await expect(
        page.locator('[aria-label="Open Run the migration audit. on Tower"]'),
      ).toBeAttached();
      await checkHandOffs(page);
      await checkStartedCards(page);

      // Chips wrap with the text rather than pushing the page sideways.
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      expect(
        await page.evaluate(() => {
          const message = document
            .querySelector('[aria-label=Transcript] .message-text')
            ?.getBoundingClientRect();

          return (
            !!message &&
            Array.from(document.querySelectorAll('[aria-label=Transcript] .inline-mention')).every(
              (chip) => chip.getBoundingClientRect().right <= message.right + 1,
            )
          );
        }),
      ).toBe(true);
    });
  });

test('a chat this conversation started on an instance shows as a chip once the caret leaves it', async ({
  page,
  openMentions,
}) => {
  await openMentions();
  await page.keyboard.insertText('@tower:1');
  await waitForOption(page, 'Run the migration audit, a chat on Tower');
  // It's listed by the number it's mentioned with, under a heading that says what's there.
  await expect(menu(page).locator('.mention-menu-heading')).toHaveText([
    'Instances and their chats',
  ]);
  await expect(menu(page).locator('.slash-description')).toHaveText([
    '@tower:1 · Claude Opus 5.5 · Done',
  ]);
  await page.keyboard.press('Escape');
  await page.keyboard.insertText(' and check the index too');
  await expect(page.locator('.cm-content [data-mention="conversation"]')).toBeAttached();
  expect(await chips(page, '.cm-content')).toEqual([
    ['conversation', 'Tower · Run the migration audit'],
  ]);
});

test("pressing a chat started on an instance that doesn't answer says so under the card", async ({
  page,
  openMentions,
}) => {
  await openMentions();
  await page.locator('[aria-label="Open Run the migration audit on Tower"]').click();
  await expect(page.locator('.send-notes').getByRole('status')).toHaveText(
    "Tower isn't answering.",
  );
});

test('offers global and project definitions and a general helper, and renders a new-agent chip', async ({
  page,
  openMentions,
}) => {
  await openMentions();
  await page.keyboard.insertText('@');

  for (const title of [
    'Start Coder, a new global subagent',
    'Start Reviewer, a new global subagent',
    'Start Project, a new project subagent',
    'Start a new subagent',
  ])
    await waitForOption(page, title);

  expect(
    await identity(
      page,
      '[aria-label="Mentions"] [data-mention="definition"][title^="Start Reviewer"]',
    ),
  ).toEqual({ agent: true, color: 'orange', glyph: REVIEWER_ICON });
  expect(await identity(page, '[aria-label="Mentions"] [data-mention="new-agent"]')).toEqual({
    agent: true,
    color: null,
    glyph: 'bot',
  });
  await expect(menu(page)).toContainText('Global · Implement changes');
  await expect(menu(page)).toContainText('Project · Project checks');

  await page.keyboard.insertText('rev');
  await waitForOption(page, 'Start Reviewer, a new global subagent');

  // A mouse click picks it, and the composer keeps the focus.
  await menu(page)
    .getByRole('option')
    .filter({ has: page.locator('[title="Start Reviewer, a new global subagent"]') })
    .click();
  await expect(page.locator('.cm-content [data-mention="definition"]')).toBeAttached();
  expect(await chips(page, '.cm-content')).toEqual([['definition', `${REVIEWER_ICON}Reviewer`]]);
  expect(await identity(page, '.cm-content [data-mention="definition"]')).toEqual({
    agent: true,
    color: 'orange',
    glyph: REVIEWER_ICON,
  });
  await expect(content(page)).toBeFocused();
  // Its models come next, and typing the assignment straight away closes them.
  await expect(menu(page)).toContainText('Its own model');
  await page.keyboard.insertText('check the change');
  await expect(menu(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await untilSent(page);
  expect((await sent(page)).content).toBe('@reviewer check the change');
});

type Box = { top: number; bottom: number };

// The composer's two menus: what opens each, a row to tap, and how the text shows it picked.
const MENUS = [
  {
    name: '@ mention',
    trigger: '@',
    menu: '[aria-label="Mentions"]',
    tap: 'Start a general helper',
    picked: (page: Page) =>
      expect(page.locator('.cm-content [data-mention="new-agent"]')).toBeAttached(),
  },
  {
    name: '/ command',
    trigger: '/',
    menu: '[aria-label="Commands"]',
    tap: '/thinking',
    picked: (page: Page) => expect(content(page)).toHaveText(/^\/thinking /),
  },
];

type Menu = (typeof MENUS)[number];

const menuRows = (page: Page, { menu: selector }: Menu) =>
  page.locator(`${selector} [role=option]`);

const openMenu = async (page: Page, menuOf: Menu) => {
  await page.keyboard.insertText(menuOf.trigger);
  await expect(menuRows(page, menuOf).filter({ hasText: menuOf.tap }).first()).toBeAttached();
};

const nextFrame = (page: Page) =>
  page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));

// The box around the menu, which scrolls itself when its rows don't fit.
const menuBox = async (page: Page, menuOf: Menu) => {
  await nextFrame(page);

  return page.locator(menuOf.menu).evaluate((element) => {
    const box = element.closest('.slash-menu');

    if (!box) throw new Error('The menu has no box.');

    // The @ menu's list scrolls inside it, under its hint; the / menu scrolls whole.
    const list = getComputedStyle(element).overflowY === 'auto' ? element : box;
    const { top, bottom } = box.getBoundingClientRect();

    return {
      top,
      bottom,
      scrolls: list.scrollHeight > list.clientHeight,
      scrollTop: list.scrollTop,
    };
  });
};

// The menu fits between `bounds`' top and bottom, scrolling what doesn't.
const expectMenuWithin = async (page: Page, menuOf: Menu, bounds: Box) => {
  const box = await menuBox(page, menuOf);

  expect(box.top).toBeGreaterThanOrEqual(bounds.top);
  expect(box.bottom).toBeLessThanOrEqual(bounds.bottom);
  expect(box.scrolls).toBe(true);
};

// A point on a row, the first or the one with `text`, scrolled into the menu's view.
const rowPoint = (page: Page, menuOf: Menu, text?: string) =>
  (text ? menuRows(page, menuOf).filter({ hasText: text }) : menuRows(page, menuOf))
    .first()
    .evaluate((row) => {
      row.scrollIntoView({ block: 'nearest' });

      const box = row.getBoundingClientRect();

      return { x: Math.round(box.left + 40), y: Math.round(box.top + box.height / 2) };
    });

// A finger's fling keeps the menu scrolling after it lifts: this waits for it to hold still over a
// few frames, so a tap lands on the row that was measured.
const scrollSettled = (page: Page, menuOf: Menu) =>
  expect
    .poll(() =>
      page.locator(menuOf.menu).evaluate(async (element) => {
        const box =
          getComputedStyle(element).overflowY === 'auto' ? element : element.closest('.slash-menu');

        const before = box?.scrollTop;

        for (let frame = 0; frame < 3; frame++)
          await new Promise((resolve) => requestAnimationFrame(resolve));

        return box?.scrollTop === before;
      }),
    )
    .toBe(true);

// A finger dragged up the screen from `from`, in Chrome's touch input.
const dragUp = async (page: Page, from: { x: number; y: number }) => {
  const session = await page.context().newCDPSession(page);

  try {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });

    for (let step = 1; step <= 10; step++)
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: from.x, y: from.y - step * 15 }],
      });

    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally {
    await session.detach();
  }
};

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('the @ menu keeps its hint in view, gives each row a finger-sized target, and a tap outside closes it', async ({
    page,
    openMentions,
  }) => {
    await openMentions();
    await openMenu(page, MENUS[0]);

    const layout = await menu(page).evaluate((list) => {
      const box = list.closest('.slash-menu')?.getBoundingClientRect();

      const hint = list.parentElement
        ?.querySelector('.mention-menu-status')
        ?.getBoundingClientRect();

      const rows = [...list.querySelectorAll('[role=option]')].map(
        (row) => row.getBoundingClientRect().height,
      );

      return {
        hintInside:
          !!box &&
          !!hint &&
          hint.top >= list.getBoundingClientRect().bottom - 1 &&
          hint.bottom <= box.bottom + 1,
        listScrolls: list.scrollHeight > list.clientHeight,
        shortest: Math.min(...rows),
      };
    });

    expect(layout.hintInside).toBe(true);
    expect(layout.listScrolls).toBe(true);
    expect(layout.shortest).toBeGreaterThanOrEqual(44);

    // Just above the menu, over the transcript.
    const box = await page.locator('.mention-menu').boundingBox();

    if (!box || box.y < 30) throw new Error('No room above the menu.');

    await page.touchscreen.tap(box.x + 20, box.y - 20);
    await expect(menu(page)).toHaveCount(0);
    await expect(content(page)).toHaveText('@');
  });

  for (const menuOf of MENUS)
    test(`a finger scrolls the ${menuOf.name} menu without picking a row, and a tap picks one`, async ({
      page,
      openMentions,
    }) => {
      await openMentions();
      await openMenu(page, menuOf);
      expect((await menuBox(page, menuOf)).scrolls).toBe(true);
      await dragUp(page, await rowPoint(page, menuOf));
      await expect.poll(async () => (await menuBox(page, menuOf)).scrollTop).toBeGreaterThan(0);
      // A pick would land as the finger lifts; a frame on, the text is still only the trigger.
      await nextFrame(page);
      await expect(content(page)).toHaveText(menuOf.trigger);
      await expect(page.locator(menuOf.menu)).toHaveCount(1);

      // Putting the keyboard away blurs the composer, which leaves the menu as it was.
      await content(page).blur();
      await expect(content(page)).not.toBeFocused();
      await nextFrame(page);
      await expect(page.locator(menuOf.menu)).toHaveCount(1);
      await expect(content(page)).toHaveText(menuOf.trigger);

      await scrollSettled(page, menuOf);
      await rowPoint(page, menuOf, menuOf.tap);
      await scrollSettled(page, menuOf);

      const tap = await rowPoint(page, menuOf, menuOf.tap);

      await page.touchscreen.tap(tap.x, tap.y);
      await menuOf.picked(page);
    });
});

for (const menuOf of MENUS)
  for (const phone of [
    { width: 390, height: 844 },
    { width: 320, height: 568 },
  ])
    test.describe(`at ${phone.width}x${phone.height}`, () => {
      test.use({ viewport: phone });

      test(`keeps the whole ${menuOf.name} menu on screen under the header and above the keyboard at ${phone.width}x${phone.height}`, async ({
        page,
        openMentions,
      }) => {
        await openMentions();

        // As on a phone: the page under the header clips what's in it, composer at the bottom.
        const panel: Box = await page.locator('.mentions-fixture').evaluate((fixture) => {
          if (!(fixture instanceof HTMLElement)) throw new Error('No fixture.');

          Object.assign(fixture.style, {
            position: 'fixed',
            inset: 'auto 0 0 0',
            height: '300px',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'flex-end',
          });

          return fixture.getBoundingClientRect().toJSON();
        });

        await openMenu(page, menuOf);

        const clipped = await menuBox(page, menuOf);

        expect(clipped.top).toBeGreaterThanOrEqual(panel.top);
        expect(clipped.scrolls).toBe(true);

        // Chromium has no on-screen keyboard: shrink the visual viewport to leave even less room
        // above the composer, panned as iOS does.
        const visible: Box = await page.locator('.composer').evaluate((composer) => {
          const box = composer.getBoundingClientRect();
          const top = Math.round(box.top - 100);
          const viewport = window.visualViewport;

          if (!viewport) throw new Error('No visual viewport.');

          Object.defineProperties(viewport, {
            offsetTop: { configurable: true, value: top },
            height: { configurable: true, value: Math.round(box.bottom) - top },
          });
          viewport.dispatchEvent(new Event('resize'));

          return { top, bottom: top + viewport.height };
        });

        await expectMenuWithin(page, menuOf, visible);
      });
    });

// Bun's fixture build doesn't expand Tailwind's @theme block as Vite does.
const themeStyles = async (themeId: string) => {
  const theme = BUILT_IN_THEMES.find((each) => each.id === themeId);

  const tailwind = await Bun.file(
    new URL('../../assets/styles/tailwind.css', import.meta.url),
  ).text();

  const aliases = /@theme static \{([^}]+)\}/.exec(tailwind)?.[1];

  if (!theme || !aliases) throw new Error(`No ${themeId} theme or Tailwind aliases.`);

  return `${themeCss(theme)}:root{${aliases}}`;
};

const applyTheme = (page: Page, css: string) =>
  page.evaluate((styles) => {
    const theme = document.createElement('style');
    const fixture = document.querySelector<HTMLElement>('.mentions-fixture');
    const panel = document.querySelector<HTMLElement>('.mentions-fixture > div');

    theme.textContent = styles;
    document.head.append(theme);

    if (!fixture || !panel) throw new Error('No fixture.');

    Object.assign(fixture.style, {
      position: 'fixed',
      inset: '0',
      maxWidth: 'none',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'flex-end',
    });
    panel.style.marginTop = '16px';
  }, css);

const checkKeyboardSelection = async (page: Page) => {
  const selected = () => menu(page).locator('[aria-selected="true"]').getAttribute('id');
  const first = await selected();

  await page.keyboard.press('ArrowDown');
  await expect.poll(selected).not.toBe(first);
  await page.keyboard.press('ArrowUp');
  await expect.poll(selected).toBe(first);
  await expect(content(page)).toHaveAttribute('aria-activedescendant', first ?? '');
};

const checkMenuStyles = async (page: Page) => {
  expect(
    await menu(page)
      .locator('[role=group]')
      .evaluateAll((groups) =>
        groups.map((group) => {
          const positions = Array.from(
            group.querySelectorAll('.slash-description'),
            (detail) => detail.getBoundingClientRect().left,
          );

          return Math.max(...positions) - Math.min(...positions) <= 1;
        }),
      ),
  ).toEqual([true, true, true, true, true, true]);

  expect(
    await menu(page)
      .getByRole('option')
      .evaluateAll((rows) => {
        const transparent = (element: Element) => {
          const style = getComputedStyle(element);

          return style.backgroundColor === 'rgba(0, 0, 0, 0)' && style.backgroundImage === 'none';
        };

        return rows.every(
          (row) =>
            (row.getAttribute('aria-selected') === 'true' ? !transparent(row) : transparent(row)) &&
            // An instance's badge is its color, as everywhere else; the rest stays clear.
            Array.from(row.querySelectorAll('*'))
              .filter((element) => !element.closest('.instance-badge'))
              .every(transparent),
        );
      }),
  ).toBe(true);
  expect(
    await menu(page)
      .locator('.inline-mention-name')
      .evaluateAll((names) =>
        names.every(
          (name) => getComputedStyle(name).color === getComputedStyle(document.body).color,
        ),
      ),
  ).toBe(true);
  // The instance's badge, as the switcher draws it: its glyph on its color, readable in any theme.
  expect(await badge(page, '[aria-label="Mentions"]')).toEqual(TOWER_BADGE);

  const blue = menu(page).locator('[data-color="blue"]').first();

  expect(
    await blue.evaluate((chip) => {
      const glyph = chip.querySelector('.agent-glyph');
      const name = chip.querySelector('.inline-mention-name');

      return !!glyph && !!name && getComputedStyle(glyph).color === getComputedStyle(name).color;
    }),
  ).toBe(false);
  await expect(
    page.locator('[aria-label="Transcript"] [data-mention="instance"]').first(),
  ).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect(
    await page.locator('.mention-menu').evaluate((element) => {
      const box = element.getBoundingClientRect();

      return box.left >= 0 && box.right <= innerWidth && element.scrollWidth <= element.clientWidth;
    }),
  ).toBe(true);
};

/** Saves the open menu to MENTION_SCREENSHOTS when that's set, to check the look by eye. */
const capture = async (page: Page, name: string) => {
  const directory = process.env.MENTION_SCREENSHOTS;

  if (!directory) return;

  await menu(page)
    .locator('[data-mention="agent"]')
    .first()
    .evaluate((agent) => agent.closest('[role=group]')?.scrollIntoView({ block: 'start' }));
  await page.screenshot({
    path: join(directory, `${process.env.MENTION_SCREENSHOT_STAGE}-${name}.png`),
  });
};

for (const width of [1280, 390])
  for (const themeId of ['one-dark', 'github-light'])
    test.describe(`at ${width}px in ${themeId}`, () => {
      test.use({ viewport: { width, height: 900 } });

      test(`keeps mention identities and keyboard selection at ${width}px in ${themeId}`, async ({
        page,
        openMentions,
      }) => {
        await openMentions();
        await applyTheme(page, await themeStyles(themeId));
        await page.keyboard.insertText('@');
        await waitForOption(page, 'Start Shop-Reviewer, a new project subagent');
        await waitForOption(page, 'src/app.ts');
        await page.evaluate(() => document.fonts.ready.then(() => undefined));

        const titles = await options(page);

        expect(titles).toContain('Start Coder, a new global subagent');
        expect(titles).toContain('Reviewer, working');
        expect(titles).toContain('Tower, a linked instance');
        expect(titles).toContain('Claude Opus 5.5');
        await checkKeyboardSelection(page);
        await checkMenuStyles(page);
        await capture(page, `${width}-${themeId}`);
        await page.keyboard.press('Escape');
        await expect(menu(page)).toHaveCount(0);
        await expect(content(page)).toHaveText('@');
      });
    });
