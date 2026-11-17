// The marketing site's screenshots, taken from a seeded demo of their own by ./capture.ts. Each one
// is written where the site imports it, at the same 1600 by 1000 as the docs' screenshots.
import { DashboardSchema } from '@visor/shared/dashboard';
import type { Page } from 'playwright';

import { type Demo, type Shot, visible } from './shot';

const media = (name: string) => `media/${name}.webp`;

/** The demo keeps its worktrees in its home, beside its development folder. */
const worktree = (repository: string, branch: string) =>
  repository.replace(/\/development\/test-chambers$/, `/worktrees/${branch}`);

const THEMES = ['tokyo-night', 'github-light', 'dracula', 'catppuccin-latte', 'one-dark'];

/** Saves the theme as Appearance would, then shows the page in it. */
const applyTheme = async (page: Page, theme: string) => {
  await page.evaluate(async (id) => {
    const response = await fetch('/api/appearance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ theme: id, custom: [] }),
    });

    if (!response.ok) throw new Error(`The theme ${id} wasn't saved.`);
  }, theme);
  // The server renders the page in the saved theme.
  await page.reload();
  await page.locator('html[data-hydrated]').waitFor({ state: 'attached' });
};

/** Types into the conversation's composer and sends, then waits for the reply to show `until`. */
const send = async (page: Page, text: string, until: string) => {
  await page.locator('.cm-content').last().click();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await visible(page, until);
};

/** The page's event stream is back, so nothing on it is still loading. */
const connected = (page: Page) =>
  page.getByText('Connected', { exact: true }).waitFor({ state: 'visible' });

const hideDetails = (page: Page) => page.getByRole('button', { name: 'Hide run details' }).click();

/** Opens the chat this capture started whose summary begins with `summary`. */
const openChat = async (page: Page, { origin }: Demo, summary: string) => {
  const response = await fetch(`${origin}/api/dashboard`);

  if (!response.ok) throw new Error(`The demo's dashboard answered ${response.status}.`);

  const { chats } = DashboardSchema.parse(await response.json());
  const chat = chats?.find((item) => item.summary.startsWith(summary));

  if (!chat) throw new Error(`No chat "${summary}" to open.`);

  await page.goto(`/chat/${chat.key}`);
  await page.locator('html[data-hydrated]').waitFor({ state: 'attached' });
};

const TAKES = 'Chamber cards: three takes';

/** Opens the demo's iPhone beside a ticket's conversation and waits for its screen. */
const openPhone = async (page: Page) => {
  await page.getByRole('button', { name: 'Open device' }).click();

  const device = page.getByRole('region', { name: 'Device' });

  const boot = device.getByRole('button', { name: 'Boot' });

  // Booted once, the phone stays on for the next shot that opens it.
  await boot.or(device.locator('canvas')).first().waitFor();

  if (await boot.isVisible()) await boot.click();

  await device.locator('canvas').waitFor({ state: 'visible' });
  await page.getByText('Waiting for the screen').waitFor({ state: 'hidden' });
};

/**
 * The browser pane's picks need the desktop app, so this puts the chosen take's card in the
 * composer as a pick would, through the app's own picks module, then boxes the chamber in test.
 */
const markUpPick = async (page: Page, demo: Demo) => {
  await openChat(page, demo, 'Give me three takes');
  await page
    .getByRole('button', { name: `Open ${TAKES}` })
    .first()
    .click();

  const viewer = page.getByRole('dialog', { name: TAKES });
  const card = viewer.frameLocator('iframe').locator('.take.pick .phone');
  const box = await card.boundingBox();
  const image = (await card.screenshot()).toString('base64');

  if (!box) throw new Error('The chosen take has no card to pick.');

  await viewer.getByRole('button', { name: 'Close artifact' }).click();

  const key = new URL(page.url()).pathname.split('/').at(-1);

  await page.evaluate(
    async ({ picks, ticketKey, pick }) => {
      // The module the app itself loaded, from the demo's development server.
      // oxlint-disable-next-line react-doctor/no-dynamic-import-path -- Runs in the demo's page, not a bundle.
      const { addPick } = (await import(picks)) as {
        addPick: (key: string, added: typeof pick) => void;
      };

      addPick(ticketKey, pick);
    },
    {
      picks: '/src/web/browser/picks.ts',
      ticketKey: key ?? '',
      pick: {
        kind: 'element' as const,
        url: 'https://test-chambers.aperture.example/chambers',
        title: 'Chamber status · Test Chambers',
        image,
        size: { width: Math.round(box.width), height: Math.round(box.height) },
        element: {
          selector: 'section.chamber-grid',
          html: '<section class="chamber-grid" aria-label="Chambers">…</section>',
          text: 'Chamber 04 In test Chamber 01 Ready',
          styles: { display: 'grid' },
        },
      },
    },
  );
  await page.getByRole('button', { name: /^Mark up / }).click();
  await page.getByRole('radio', { name: 'Box' }).click();

  const canvas = page.getByLabel('Screenshot to draw on');
  const area = await canvas.boundingBox();

  if (!area) throw new Error('The mark-up dialog has nothing to draw on.');

  // Around the chamber in test, the first in the stack.
  await page.mouse.move(area.x + area.width * 0.03, area.y + area.height * 0.03);
  await page.mouse.down();
  await page.mouse.move(area.x + area.width * 0.97, area.y + area.height * 0.42, { steps: 8 });
  await page.mouse.up();
};

/**
 * Todos that start from a ticket or a project, beside the demo's own, and one started as a chat
 * that takes its time, so its row shows the work going. The project gets a colour and icon for its
 * chips. The docs' demo, and the app's visual baselines from it, keep the seed as it is.
 */
const addStartableTodos = async (page: Page, { repository }: Demo) => {
  const todos = [
    { title: 'Send a welcome email after onboarding', ticket: 'TEST-421', project: repository },
    { title: 'Fix the cake countdown on the rewards page', ticket: 'TEST-426' },
    { title: 'Add a status filter to the chamber list', project: repository },
    {
      title: 'Check the chamber pages for broken links',
      notes: 'Go through every chamber page and take your time.',
      started: true,
    },
  ];

  await page.evaluate(
    async ({ added, folder }) => {
      const post = async (path: string, body: object) => {
        const response = await fetch(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });

        if (!response.ok) throw new Error(`${path} answered ${response.status}.`);

        return (await response.json()) as { id: string; revision: number };
      };

      // The project in a colour and icon, as its chips show them.
      await post('/api/projects/edit', {
        path: folder,
        name: 'test-chambers',
        color: 'orange',
        icon: 'globe',
      });

      for (const { started, ...todo } of added) {
        const { id, revision } = await post('/api/todos', { notes: '', ...todo });

        // Start, as its button would.
        if (started) await post(`/api/todos/${id}/start`, { revision, action: 'run' });
      }
    },
    { added: todos, folder: repository },
  );
  await page.reload();
  await page.locator('html[data-hydrated]').waitFor({ state: 'attached' });
  await visible(page, 'Collect ideas for the next iteration');
  await page.locator('.todo-row .todo-chip', { hasText: 'Working' }).waitFor();
};

export const SITE_SHOTS: Shot[] = [
  {
    name: 'site-editor',
    demo: 'site',
    file: media('editor'),
    path: () => '/code',
    // Each file opens in a tab of its own, the one the shot ends on last, and a question about
    // line 3 waits in its comment box, which sends to TEST-431's conversation.
    prepare: async (page, { repository }) => {
      const folder = worktree(repository, 'TEST-431-add-greeting-banner');

      for (const file of ['README.md', 'src/chambers.test.ts', 'src/chambers.ts']) {
        await page.goto(`/code?${new URLSearchParams({ folder, file })}`);
        await page.locator('html[data-hydrated]').waitFor({ state: 'attached' });
        await page.getByRole('button', { name: `Close ${file.split('/').at(-1)}` }).waitFor();
      }

      await visible(page, 'chamberStatus');
      await page.locator('.cm-lineNumbers .cm-gutterElement', { hasText: /^3$/ }).click();
      await visible(page, 'Comment on src/chambers.ts:3');
      await page.locator('.cm-content[data-language="markdown"]').click();
      await page.keyboard.type('Should chamber 09 show Under review instead of nothing?');
    },
  },
  {
    name: 'site-linked-device',
    demo: 'site',
    file: media('linked-device'),
    path: () => '/development/TEST-436',
    prepare: openPhone,
  },
  {
    name: 'site-btw',
    demo: 'site',
    file: media('btw'),
    path: () => '/development/TEST-436',
    prepare: async (page) => {
      await page
        .getByRole('region', { name: 'Conversation', exact: true })
        .locator('.cm-content')
        .click();
      await page.keyboard.type('/btw how do other status boards stack on phones?');
      await page.keyboard.press('Enter');
      await visible(page, 'status filter');
    },
  },
  {
    name: 'site-guided',
    demo: 'site',
    file: media('guided'),
    path: () => '/github/aperture/test-chambers/pull/124?tab=files',
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Guided review' }).click();
      await visible(page, 'The rest is mechanical');
    },
    realClock: true,
  },
  {
    name: 'site-linked-side',
    demo: 'site',
    file: media('linked-side'),
    path: ({ repository }) =>
      `/code?${new URLSearchParams({ folder: worktree(repository, 'TEST-431-add-greeting-banner'), file: 'src/chambers.ts' })}`,
    // A comment on `return undefined;`, sent to a new side chat rather than TEST-431's conversation.
    prepare: async (page) => {
      await visible(page, 'chamberStatus');
      await page.locator('.cm-lineNumbers .cm-gutterElement', { hasText: /^3$/ }).click();
      await visible(page, 'Comment on src/chambers.ts:3');
      await page.locator('.cm-content[data-language="markdown"]').click();
      await page.keyboard.type('Why does chamber 09 return undefined here?');
      await page.getByRole('button', { name: /^Send to .*Choose another$/ }).click();
      await page.getByRole('option', { name: 'New side chat' }).click();
      await page.getByRole('button', { name: 'Send now' }).click();
      await visible(page, 'Under review');
    },
  },
  {
    name: 'site-linked-conversation',
    demo: 'site',
    file: media('linked-conversation'),
    path: () => '/jira/TEST-412',
    // Started from the ticket, in the project, where the agent links the ticket's pull request.
    prepare: async (page) => {
      await page.getByRole('button', { name: 'Start a chat' }).click();
      await page.getByRole('menuitem', { name: /^test-chambers/ }).click();
      await page.waitForURL(/link=TEST-412/);
      await send(
        page,
        'Pick up TEST-412: show saved carts on the account page, and answer Cave on the PR.',
        'answer him on the PR',
      );
      await hideDetails(page);
    },
    realClock: true,
  },
  {
    name: 'site-linked-jira',
    demo: 'site',
    file: media('linked-jira'),
    path: () => '/jira/TEST-412',
    prepare: (page) => visible(page, /^Pick up TEST-412/),
    realClock: true,
  },
  {
    name: 'site-linked-pr',
    demo: 'site',
    file: media('linked-pr'),
    path: () => '/github/aperture/test-chambers/pull/124',
    prepare: async (page) => {
      await visible(page, /^Pick up TEST-412/);
      // The sidebar's pull requests and the linked ticket's summary load after the page.
      await visible(page, 'Bump react-native');
      await page.getByText('Code Review').last().waitFor();
      await connected(page);
      await page.getByRole('heading', { name: 'Linked work' }).scrollIntoViewIfNeeded();
    },
    realClock: true,
  },
  {
    name: 'site-iphone',
    demo: 'site',
    file: media('iphone'),
    path: () => '/projects',
    // Three takes as an artifact, the owner's pick, and the result on the iPhone beside it.
    prepare: async (page) => {
      await page.getByRole('button', { name: 'New chat' }).first().click();
      await visible(page, 'In the folder');
      await send(page, 'Give me three takes on the chamber cards for phones.', 'My pick.');
      await send(page, 'Go with A', 'Going with A.');
      await hideDetails(page);
      await openPhone(page);
    },
  },
  {
    name: 'site-artifact',
    demo: 'site',
    file: media('artifact'),
    path: () => '/chat',
    prepare: async (page, demo) => {
      await openChat(page, demo, 'Give me three takes');
      await page
        .getByRole('button', { name: `Open ${TAKES}` })
        .first()
        .click();
      await page
        .getByRole('dialog', { name: TAKES })
        .frameLocator('iframe')
        .getByText('Visor’s pick')
        .waitFor();
    },
  },
  {
    name: 'site-browser',
    demo: 'site',
    file: media('browser'),
    path: () => '/chat',
    prepare: markUpPick,
  },
  {
    name: 'site-machines',
    demo: 'site',
    file: media('machines'),
    path: () => '/chat',
    // Handed to GLaDOS, the demo's stand-in second Visor, with an @ mention; its report comes back.
    prepare: async (page) => {
      await page.locator('.cm-content').last().click();
      await page.keyboard.type('@glad');
      await page.getByRole('option', { name: /GLaDOS/ }).click();
      await page.keyboard.type(' run the migration audit on staging');
      await page.keyboard.press('Enter');
      await visible(page, 'Want me to open a ticket');
      await hideDetails(page);
    },
  },
  // After the others, as each leaves the demo in its theme, and One Dark puts it back.
  ...THEMES.map((theme): Shot => ({
    name: `site-theme-${theme}`,
    demo: 'site',
    file: media(`theme-${theme}`),
    path: () => '/development/TEST-436',
    prepare: async (page) => {
      await applyTheme(page, theme);
      await hideDetails(page);
      await visible(page, 'Got the mockup.');
      await connected(page);
    },
  })),
  // Last, since the todos it adds and the chat it starts would show in the other shots.
  {
    name: 'site-todos',
    demo: 'site',
    file: media('todos'),
    path: () => '/todos',
    prepare: addStartableTodos,
  },
];
