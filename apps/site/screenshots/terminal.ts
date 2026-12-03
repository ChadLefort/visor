// The site's terminal screenshot: `visor`'s terminal UI on Home. The CLI's own fixture driver
// (apps/cli/src/shell/shell-driver.fixture.tsx) renders it from made-up pull requests, worktrees and usage
// with a temporary home and an empty PATH, so nothing it shows is real, and prints each row as runs
// of colored text. This draws those runs in the app's terminal font and takes the picture.
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Browser } from 'playwright';
import * as z from 'zod/mini';

const CHECKOUT = join(import.meta.dirname, '../../..');
const DRIVER = join(CHECKOUT, 'apps/cli/src/shell/shell-driver.fixture.tsx');
const FONTS = join(CHECKOUT, 'packages/ui/src/assets/fonts');

const COLUMNS = 84;
const ROWS = 28;

const WIDTH = 800;
const HEIGHT = 500;

const CLOCK = /\d{1,2}:\d{2} [AP]M/;
const SHOWN_CLOCK = '9:30 AM';

const RunSchema = z.object({
  text: z.string(),
  fg: z.string(),
  bg: z.string(),
  bold: z.boolean(),
  width: z.number(),
});

type Run = z.infer<typeof RunSchema>;

const PrintedSchema = z.object({ runs: z.array(z.unknown()) });

const RowsSchema = z.array(z.array(RunSchema));

const lastFrame = (output: string) => {
  const printed = PrintedSchema.safeParse(JSON.parse(output.trim().split('\n').at(-1) ?? '{}'));
  const rows = RowsSchema.safeParse(printed.data?.runs.at(-1));

  if (!rows.success) throw new Error("The terminal UI's driver drew no frame.");

  return rows.data;
};

const renderHome = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-site-terminal-'));
  const home = join(directory, 'home');

  await mkdir(home);

  try {
    const child = Bun.spawn(
      [process.execPath, DRIVER, JSON.stringify({ width: COLUMNS, height: ROWS, keys: [] })],
      {
        cwd: directory,
        env: {
          HOME: home,
          XDG_CONFIG_HOME: join(home, '.config'),
          XDG_CACHE_HOME: join(home, '.cache'),
          PATH: join(directory, 'bin'),
        },
        stdout: 'pipe',
        stderr: 'ignore',
      },
    );

    const [output, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);

    if (code !== 0) throw new Error("The terminal UI's driver failed.");

    return lastFrame(output);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
};

const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const fixedClock = (text: string) =>
  text.replace(CLOCK, (clock) => SHOWN_CLOCK.padStart(clock.length));

// Each run is as wide as its cells, so an icon the font draws wider can't push the row along.
const cell = ({ text, fg, bg, bold, width }: Run) =>
  `<span style="width:${width}ch;color:${fg};background:${bg}${bold ? ';font-weight:700' : ''}">${escape(fixedClock(text))}</span>`;

const fontFace = async (family: string, file: string) => {
  const font = Buffer.from(await Bun.file(join(FONTS, file)).arrayBuffer()).toString('base64');

  return `@font-face { font-family: '${family}'; src: url(data:font/woff2;base64,${font}) format('woff2'); font-weight: 100 800; }`;
};

const page = async (rows: Run[][]) => {
  const background = rows[0]?.[0]?.bg ?? '#000000';

  return `<!doctype html>
<meta charset="utf-8">
<style>
  ${await fontFace('Terminal', 'jetbrains-mono.woff2')}
  ${await fontFace('Glyphs', 'nerd-glyphs.woff2')}
  html, body { margin: 0; background: ${background}; }
  body {
    width: ${WIDTH}px;
    height: ${HEIGHT}px;
    overflow: hidden;
    font: ${(WIDTH / COLUMNS / 0.6).toFixed(3)}px/${(HEIGHT / ROWS).toFixed(3)}px 'Terminal', 'Glyphs', monospace;
    font-variant-ligatures: none;
  }
  div { height: ${(HEIGHT / ROWS).toFixed(3)}px; white-space: pre; }
  span { display: inline-block; height: 100%; vertical-align: top; }
</style>
${rows.map((row) => `<div>${row.map(cell).join('')}</div>`).join('\n')}`;
};

export const takeTerminal = async (browser: Browser) => {
  const context = await browser.newContext({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: 2,
  });

  try {
    const tab = await context.newPage();

    await tab.setContent(await page(await renderHome()));
    await tab.evaluate(() => document.fonts.ready);

    return await tab.screenshot();
  } finally {
    await context.close();
  }
};
