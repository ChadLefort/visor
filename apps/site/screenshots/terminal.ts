// The site's terminal screenshot: `visor`'s terminal UI on Home. The CLI's own fixture driver
// (apps/cli/src/shell-driver.fixture.tsx) renders it from made-up pull requests, worktrees and usage
// with a temporary home and an empty PATH, so nothing it shows is real, and prints each row as runs
// of colored text. This draws those runs in the app's terminal font and takes the picture.
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Browser } from 'playwright';

const CHECKOUT = join(import.meta.dirname, '../../..');
const DRIVER = join(CHECKOUT, 'apps/cli/src/shell-driver.fixture.tsx');
const FONTS = join(CHECKOUT, 'packages/ui/src/assets/fonts');

/** The cells Home gets: wide enough for the rail beside the pane, tall enough for its roomy spacing. */
const COLUMNS = 84;
const ROWS = 28;

/** The picture's size in CSS pixels, taken at twice that, like the site's other screenshots. */
const WIDTH = 800;
const HEIGHT = 500;

/** The title bar's clock, which the driver reads from the real time. */
const CLOCK = /\d{1,2}:\d{2} [AP]M/;
const SHOWN_CLOCK = '9:30 AM';

type Run = { text: string; fg: string; bg: string; bold: boolean; width: number };

const isRun = (value: unknown): value is Run =>
  typeof value === 'object' &&
  value !== null &&
  'text' in value &&
  typeof value.text === 'string' &&
  'fg' in value &&
  typeof value.fg === 'string' &&
  'bg' in value &&
  typeof value.bg === 'string' &&
  'bold' in value &&
  typeof value.bold === 'boolean' &&
  'width' in value &&
  typeof value.width === 'number';

const isRows = (value: unknown): value is Run[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every(isRun));

/** The last frame the driver printed, as rows of runs. */
const lastFrame = (output: string) => {
  const printed: unknown = JSON.parse(output.trim().split('\n').at(-1) ?? '{}');

  const frames =
    typeof printed === 'object' && printed !== null && 'runs' in printed ? printed.runs : undefined;

  const rows: unknown = Array.isArray(frames) ? frames.at(-1) : undefined;

  if (!isRows(rows)) throw new Error("The terminal UI's driver drew no frame.");

  return rows;
};

/** Home's rows from the driver, in a home and a PATH that hold nothing of the owner's. */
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

/** A clock of the same width, so the title bar keeps its place whatever the time was. */
const fixedClock = (text: string) =>
  text.replace(CLOCK, (clock) => SHOWN_CLOCK.padStart(clock.length));

// Each run is as wide as its cells, so an icon the font draws wider can't push the row along.
const cell = ({ text, fg, bg, bold, width }: Run) =>
  `<span style="width:${width}ch;color:${fg};background:${bg}${bold ? ';font-weight:700' : ''}">${escape(fixedClock(text))}</span>`;

const fontFace = async (family: string, file: string) => {
  const font = Buffer.from(await Bun.file(join(FONTS, file)).arrayBuffer()).toString('base64');

  return `@font-face { font-family: '${family}'; src: url(data:font/woff2;base64,${font}) format('woff2'); font-weight: 100 800; }`;
};

/** The frame as a page: one row per line, each cell a `ch` wide, filling the picture edge to edge. */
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

/** The terminal UI's Home, as a PNG the size of the site's other screenshots. */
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
