import { ticketPath } from '@visor/shared/chats/ticket-path';
import type { Page } from 'playwright';
import * as z from 'zod/mini';

import { DEMO_REPO } from '~/demo/github';
import { LARGE_PULL } from '~/demo/large-pulls/large-pulls';

import { openSettled, settled, timed } from './browser';
import type { Sample } from './browser';
import { measured, percentile } from './metrics';
import type { Metric } from './metrics';
import { post, recordEvents } from './server';

const ROUNDS = 5;

const ChatSchema = z.object({ key: z.string() });

const BoxSchema = z.object({ x: z.number(), y: z.number() });

type Round = (page: Page, index: number) => Promise<Sample[]>;

type Interaction = {
  name: string;
  start: (origin: string) => Promise<{ path: string; round: Round }>;
};

const until = async (page: Page, expression: string, what: string) => {
  const deadline = performance.now() + 10_000;

  while (performance.now() < deadline) {
    if ((await page.evaluate(expression)) === true) return;

    await Bun.sleep(25);
  }

  throw new Error(`${what} did not happen within 10s.`);
};

// oxlint-disable-next-line visor/comments
// Rows can still be sliding after the last round, so a target's center counts once two frames agree on it.
const click = async (page: Page, selector: string) => {
  const center = `new Promise((resolve) => requestAnimationFrame(() => { const box = document.querySelector(${JSON.stringify(selector)})?.getBoundingClientRect(); resolve(box && { x: box.x + box.width / 2, y: box.y + box.height / 2 }); }))`;

  let { x, y } = BoxSchema.parse(await page.evaluate(center));

  for (let tries = 0; tries < 60; tries += 1) {
    const next = BoxSchema.parse(await page.evaluate(center));

    if (next.x === x && next.y === y) return page.mouse.click(x, y);

    ({ x, y } = next);
  }

  throw new Error(`${selector} kept moving.`);
};

const COMPOSER = '.composer-wrap .cm-content';
const DRAFT = 'Keep the pricing card on one line';

const composerEmpty = `Boolean(document.querySelector('${COMPOSER} .cm-placeholder'))`;

const newChat = async (origin: string) => {
  const { key } = ChatSchema.parse(
    await post(origin, '/api/chats', {
      content: 'Draft a short note for the team.',
      mode: 'folder',
    }),
  );

  const conversation = recordEvents(origin, `${ticketPath(key)}/events`);

  try {
    await conversation.quiet(0);
  } finally {
    await conversation.stop();
  }

  return key;
};

const typing: Interaction = {
  name: 'typing in a chat',
  start: async (origin) => ({
    path: `/chat/${await newChat(origin)}`,
    round: async (page) => {
      await click(page, COMPOSER);

      const samples = await timed(page, 'Typing', async () => {
        await page.keyboard.type(DRAFT);
        await until(
          page,
          `document.querySelector('${COMPOSER}')?.textContent === ${JSON.stringify(DRAFT)}`,
          'Typing',
        );
      });

      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('Backspace');
      await until(page, composerEmpty, 'Clearing the composer');

      return samples;
    },
  }),
};

const sending: Interaction = {
  name: 'sending a message',
  start: async (origin) => {
    const key = await newChat(origin);

    return {
      path: `/chat/${key}`,
      round: async (page, index) => {
        await click(page, COMPOSER);
        await page.keyboard.type(`Follow-up ${index + 1}: keep the annual toggle where it is.`);

        const conversation = recordEvents(origin, `${ticketPath(key)}/events`);

        try {
          const sent = performance.now();

          const samples = await timed(page, 'Sending', async () => {
            await page.keyboard.press('Enter');
            await until(page, composerEmpty, 'Sending');
          });

          await conversation.quiet(sent);

          return samples;
        } finally {
          await conversation.stop();
        }
      },
    };
  },
};

const visit = (page: Page, href: string, selector: string) =>
  timed(page, `Opening ${href}`, async () => {
    await click(page, selector);
    await until(page, `location.pathname === ${JSON.stringify(href)}`, `Opening ${href}`);
    await settled(page, href, 30_000, 250);
  });

const ROWS = 'a[href^="/work/"], a[href^="/chat/"]';

const opening: Interaction = {
  name: 'opening a conversation from the list',
  start: async () => ({
    path: '/chat',
    round: async (page, index) => {
      if (index > 0) {
        await page.evaluate("window.__TSR_ROUTER__.navigate({ href: '/chat' })");
        await settled(page, '/chat', 30_000, 250);
      }

      const rows = z
        .array(z.string())
        .check(z.minLength(1))
        .parse(
          await page.evaluate(
            `[...document.querySelectorAll('${ROWS}')].map((row) => row.getAttribute('href'))`,
          ),
        );

      const href = rows[index % rows.length];

      return visit(page, href, `a[href="${href}"]`);
    },
  }),
};

const SECTIONS = ['/settings/keyboard', '/settings/notifications'];

const switching: Interaction = {
  name: 'switching a settings section',
  start: async () => ({
    path: '/settings/account',
    round: (page, index) => {
      const href = SECTIONS[index % SECTIONS.length];

      return visit(page, href, `.settings-nav a[href="${href}"]`);
    },
  }),
};

const OPEN_TODO = `document.querySelector('.todo-row:has(.todo-check input:not(:checked))')?.dataset.todo`;

const checking: Interaction = {
  name: 'checking off a todo',
  start: async () => ({
    path: '/todos',
    round: async (page) => {
      await until(page, `Boolean(${OPEN_TODO})`, 'Loading an open todo');

      const id = z.string().parse(await page.evaluate(OPEN_TODO));

      const box = `[data-todo="${id}"] .todo-check`;

      const samples = await timed(page, 'Checking off a todo', async () => {
        await click(page, box);
        await until(
          page,
          `!document.querySelector('${box} input:not(:checked)')`,
          'Checking off a todo',
        );
      });

      await settled(page, '/todos', 30_000, 250);

      return samples;
    },
  }),
};

const PALETTE = '[aria-label="Search Visor"]';

const palette: Interaction = {
  name: 'opening the command palette',
  start: async () => ({
    path: '/work/TEST-436',
    round: async (page) => {
      const samples = await timed(page, 'Opening the palette', async () => {
        await page.keyboard.press('ControlOrMeta+p');
        await until(page, `Boolean(document.querySelector('${PALETTE}'))`, 'Opening the palette');
      });

      await page.keyboard.press('Escape');
      await until(page, `!document.querySelector('${PALETTE}')`, 'Closing the palette');

      return samples;
    },
  }),
};

const DIFF = '.diff-preview';

const DIFF_PANE = '.diff-review-preview';
const DIFF_TOP = `document.querySelector('${DIFF_PANE} [data-code-preview]')?.scrollTop`;

const largePull = (page: Page, tab = '') =>
  page.evaluate(
    `window.__TSR_ROUTER__.navigate({ href: '/github/${DEMO_REPO}/pull/${LARGE_PULL}${tab}' })`,
  );

const FILES_TAB = '.pull-tabs a[href*="tab=files"]';

const openingDiff: Interaction = {
  name: 'opening the files of a large pull request',
  start: async () => ({
    path: `/github/${DEMO_REPO}/pull/${LARGE_PULL}`,
    round: async (page) => {
      const samples = await timed(page, 'Opening Files', async () => {
        await click(page, FILES_TAB);
        await until(page, `Boolean(document.querySelector('${DIFF}'))`, 'Opening Files');
      });

      await largePull(page);
      await settled(page, 'the pull request', 30_000, 250);

      return samples;
    },
  }),
};

const pagingDiff: Interaction = {
  name: 'paging through a large diff and back',
  start: async () => ({
    path: `/github/${DEMO_REPO}/pull/${LARGE_PULL}?tab=files`,
    round: async (page) => {
      await until(page, `Boolean(document.querySelector('${DIFF}'))`, 'Reading the diff');
      await page.evaluate(`document.querySelector('${DIFF_PANE}').focus()`);

      return timed(page, 'Paging through the diff', async () => {
        for (let press = 0; press < 20; press += 1) await page.keyboard.press('PageDown');

        await until(page, `${DIFF_TOP} > 0`, 'Paging down the diff');

        for (let press = 0; press < 20; press += 1) await page.keyboard.press('PageUp');

        await until(page, `${DIFF_TOP} === 0`, 'Paging back up the diff');
      });
    },
  }),
};

const INTERACTIONS = [
  openingDiff,
  pagingDiff,
  palette,
  switching,
  opening,
  checking,
  typing,
  sending,
];

const measureOne = async (origin: string, { name, start }: Interaction) => {
  const { path, round } = await start(origin);
  const { page, close } = await openSettled(origin + path);

  try {
    const samples: Sample[] = [];

    for (let index = 0; index < ROUNDS; index += 1) samples.push(...(await round(page, index)));

    const p98 = (key: keyof Sample) =>
      percentile(
        samples.map((sample) => sample[key]),
        0.98,
      );

    return [
      measured('interaction', `interaction: ${name}`, p98('duration')),
      measured('interaction', `interaction: ${name} processing`, p98('processing')),
    ];
  } finally {
    await close();
  }
};

export const measureInteractions = async (origin: string): Promise<Metric[]> => {
  const metrics: Metric[] = [];

  for (const interaction of INTERACTIONS) metrics.push(...(await measureOne(origin, interaction)));

  return metrics;
};
