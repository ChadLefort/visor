import { resolve, sep } from 'node:path';

import { chromeExecutable } from '@visor/testing/browser/chrome';
import { chromium } from 'playwright';
import * as z from 'zod/mini';

import { THEME_CONTRAST } from './contrast';

const started = performance.now();
const root = resolve('storybook-static');

const index = z
  .object({ entries: z.record(z.string(), z.object({ id: z.string(), type: z.string() })) })
  .parse(await Bun.file(resolve(root, 'index.json')).json());

const stories = Object.values(index.entries).filter(({ type }) => type === 'story');

if (!stories.length) throw new Error('Storybook has no stories.');

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    const path = resolve(root, `.${new URL(request.url).pathname}`);

    if (!path.startsWith(`${root}${sep}`)) return new Response(null, { status: 404 });

    const file = Bun.file(path);

    return (await file.exists()) ? new Response(file) : new Response(null, { status: 404 });
  },
});

const browser = await chromium
  .launch({ executablePath: chromeExecutable() })
  .catch(async (error: unknown) => {
    await server.stop(true);
    throw error;
  });

const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });

let failures = 0;

type StoryResult = {
  status: string;
  reporters: {
    type: string;
    status: string;
    result: {
      violations?: {
        id: string;
        nodes: { failureSummary: string }[];
      }[];
      error?: unknown;
    };
  }[];
};

try {
  for (const theme of ['one-dark', 'github-light']) {
    for (const { id } of stories) {
      const query = new URLSearchParams({ id, viewMode: 'story', globals: `theme:${theme}` });

      await page.goto(`${server.url}iframe.html?${query}`);
      await page.waitForFunction(
        `window.__STORYBOOK_ADDONS_CHANNEL__?.last('storyFinished')?.[0]?.storyId === ${JSON.stringify(id)}`,
        undefined,
        { timeout: 25_000 },
      );

      const result = await page.evaluate<StoryResult>(
        "window.__STORYBOOK_ADDONS_CHANNEL__.last('storyFinished')[0]",
      );

      const a11y = result.reporters.find(({ type }) => type === 'a11y');

      const violations = a11y?.result.violations ?? [];
      const known = THEME_CONTRAST.find((item) => item.theme === theme && item.story === id);

      const recorded =
        known &&
        violations.length === 1 &&
        violations[0]?.id === 'color-contrast' &&
        violations[0].nodes.length === 1;

      const errors = await page.evaluate(
        "['storyErrored', 'storyThrewException', 'playFunctionThrewException', 'unhandledErrorsWhilePlaying'].some(event => window.__STORYBOOK_ADDONS_CHANNEL__.last(event))",
      );

      const passed = result.status === 'success' && a11y?.status === 'passed';

      if (errors || (!passed && !recorded)) {
        failures++;
        console.error(`${theme} / ${id}: ${JSON.stringify(a11y?.result.error ?? violations)}`);
      } else if (recorded) {
        console.log(
          `Recorded theme contrast: ${theme} / ${id}: ${violations[0]?.nodes[0]?.failureSummary}`,
        );
      }
    }

    console.log(`Checked ${stories.length} stories in ${theme}.`);
  }
} finally {
  await browser.close().finally(() => server.stop(true));
}

console.log(
  `Storybook a11y: ${stories.length * 2} checks, ${failures} failures in ${((performance.now() - started) / 1000).toFixed(1)}s.`,
);

if (failures) process.exitCode = 1;
