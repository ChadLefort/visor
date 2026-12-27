import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import { chromium, test as base } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { parseOrThrow } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { noDeviceScreens } from '~/server/devices/screens.fixture';
import { createConfinement } from '~/server/files/confinement';

import { createBrowserTools } from './tools';

type Step = { action: string } & Record<string, unknown>;

type Picture = { type: 'image'; data: string; mimeType: string };

type RealPage = {
  page: Page;
  show: (html: string, address?: string) => Promise<void>;
  step: (step: Step) => Promise<string>;
  ask: (step: Step) => Promise<string>;
  screens: () => Promise<string[]>;
  picture: (step: Step) => Promise<{ width: number; height: number; text: string }>;
};

const PATIENCE_MS = 2500;

// oxlint-disable-next-line visor/comments -- what JSON does to a quote
/** Holds a quote, which is spelled another way once it is inside a quoted name. */
export const FILLED_SECRET = 'pa"ss phrase';

const ListedSchema = z.array(z.object({ screen: z.string() }));

const freePort = async () => {
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });
  const { port } = server;

  await server.stop(true);

  return port;
};

const textOf = (output: readonly { type: string; text?: string }[] = []) =>
  output.flatMap(({ type, text }) => (type === 'text' ? [text ?? ''] : [])).join('\n');

export const test = base.extend<
  { real: RealPage },
  { chrome: { browser: Browser; endpoint: string } }
>({
  chrome: [
    async ({ launchOptions }, use) => {
      const port = await freePort();

      const browser = await chromium.launch({
        ...launchOptions,
        args: [...(launchOptions.args ?? []), `--remote-debugging-port=${port}`],
      });

      await use({ browser, endpoint: `http://127.0.0.1:${port}` });
      await browser.close();
    },
    { scope: 'worker' },
  ],
  real: async ({ chrome, viewport }, use) => {
    const context = await chrome.browser.newContext({ viewport });
    const page = await context.newPage();

    // oxlint-disable-next-line visor/comments -- Playwright dismisses dialogs by default
    // Playwright answers a page's own dialogs itself unless something listens for them.
    page.on('dialog', () => {});

    const workspace = await realpath(await mkdtemp(join(tmpdir(), 'visor-real-page-')));

    await writeFile(join(workspace, '.env.agent.local'), `APP_PASSWORD='${FILLED_SECRET}'\n`);

    const [screen] = createBrowserTools(
      async () => ({ chromeEndpoint: chrome.endpoint, workspace }),
      createConfinement('/memory'),
      noDeviceScreens,
      PATIENCE_MS,
    );

    const run = async (caller: 'model' | 'tools', step: Step) => {
      const api = {
        caller,
        callId: 'call/script',
        conversationId: 'chat',
      } as unknown as ToolExecutionApi;

      const result = await screen?.execute(step, api, BACKGROUND_CONTEXT);

      if (!result || 'kind' in result) throw new Error('The screen tool gave no answer.');

      return result;
    };

    await use({
      page,
      show: async (html, address = 'http://page.test/') => {
        await page.route(address.replace(/#.*/, ''), (route) =>
          route.fulfill({ contentType: 'text/html', body: `<!doctype html>${html}` }),
        );
        await page.goto(address);
      },
      step: async (step) => textOf((await run('tools', step)).output),
      ask: async (step) => textOf((await run('model', step)).output),
      screens: async () => {
        const { output } = await run('tools', { action: 'list' });

        const listed = parseOrThrow(
          ListedSchema,
          JSON.parse(textOf(output)),
          () => new Error('The screen tool listed no pages.'),
        );

        return listed.map(({ screen }) => screen);
      },
      picture: async (step) => {
        const { output, structuredOutput } = await run('tools', step);
        const bytes = Buffer.from((structuredOutput as Picture).data, 'base64');

        return { ...(await new Bun.Image(bytes).metadata()), text: textOf(output) };
      },
    });
    await context.close();
    await rm(workspace, { recursive: true, force: true });
  },
});
