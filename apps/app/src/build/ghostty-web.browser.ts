import { fileURLToPath } from 'node:url';

import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser/browser.fixture';
import type * as GhosttyWeb from 'ghostty-web';

import { ghosttyWebWithoutInlineWasm } from './ghostty-web';

const DIST = new URL('../../../../node_modules/ghostty-web/dist/', import.meta.url);

const dist = (file: string) => Bun.file(fileURLToPath(new URL(file, DIST)));

const patched = async () => {
  const { transform } = ghosttyWebWithoutInlineWasm();

  if (!transform || typeof transform === 'function') throw new Error('The plugin has no handler.');

  const result = await transform.handler.call(
    {} as never,
    await dist('ghostty-web.js').text(),
    '/node_modules/ghostty-web/dist/ghostty-web.js',
    undefined as never,
  );

  if (!result || typeof result === 'string' || typeof result.code !== 'string') {
    throw new Error('The plugin left ghostty-web as it was.');
  }

  return result.code;
};

const JS = 'text/javascript';

const MODULE = '/ghostty/ghostty-web.js';
const WASM = '/ghostty/ghostty-vt.wasm';

const openTerminal = async (page: Page) => {
  await page.route('**/ghostty/**', async (route) => {
    const { pathname } = new URL(route.request().url());

    if (pathname === MODULE) {
      return route.fulfill({ contentType: JS, body: await patched() });
    }

    if (pathname === WASM) {
      return route.fulfill({
        contentType: 'application/wasm',
        body: Buffer.from(await dist('ghostty-vt.wasm').arrayBuffer()),
      });
    }

    if (pathname.endsWith('.js')) {
      return route.fulfill({
        contentType: JS,
        body: await dist(pathname.slice('/ghostty/'.length)).text(),
      });
    }

    return route.fulfill({ contentType: 'text/html', body: '<div id="host"></div>' });
  });
  await page.clock.install();
  await page.goto('/ghostty/');

  return page.evaluateHandle(
    async ([module, wasm]) => {
      const { Ghostty, Terminal } = (await import(module)) as typeof GhosttyWeb;
      const host = document.querySelector<HTMLElement>('#host');

      if (!host) throw new Error('The page has no host.');

      const terminal = new Terminal({
        ghostty: await Ghostty.load(wasm),
        cursorBlink: true,
        cols: 40,
        rows: 10,
        scrollback: 1000,
      });

      terminal.open(host);

      const counted = { terminal, frames: 0 };
      const request = window.requestAnimationFrame.bind(window);

      window.requestAnimationFrame = (draw) => {
        counted.frames += 1;

        return request(draw);
      };

      return counted;
    },
    [MODULE, WASM],
  );
};

const picture = (page: Page) =>
  page.locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());

test('a quiet terminal draws only when its cursor blinks', async ({ page }) => {
  const terminal = await openTerminal(page);

  await terminal.evaluate(({ terminal: shown }) => shown.write('$ '));
  await page.clock.runFor(100);

  const lit = await picture(page);

  await terminal.evaluate((counted) => {
    counted.frames = 0;
  });
  await page.clock.runFor(530);
  expect(await picture(page)).not.toBe(lit);
  await page.clock.runFor(530);
  expect(await picture(page)).toBe(lit);
  expect(await terminal.evaluate(({ frames }) => frames)).toBeLessThanOrEqual(3);
});

test('output, a hidden cursor, a scroll and a selection each draw by themselves', async ({
  page,
}) => {
  const terminal = await openTerminal(page);
  let shown = await picture(page);

  const draws = async (change: () => Promise<unknown>) => {
    await change();
    await page.clock.runFor(40);

    const next = await picture(page);

    expect(next).not.toBe(shown);
    shown = next;
  };

  const write = (text: string) =>
    terminal.evaluate(({ terminal: open }, output) => open.write(output), text);

  await draws(() => write(Array.from({ length: 30 }, (_, line) => `line ${line}\r\n`).join('')));
  await draws(() => write('\u001B[?25l'));
  await draws(() => write('\u001B[?25h'));
  await draws(() => terminal.evaluate(({ terminal: open }) => open.scrollLines(-5)));
  await draws(() => terminal.evaluate(({ terminal: open }) => open.select(0, 1, 6)));
});

test('a program’s question is answered before the write that asks it returns', async ({ page }) => {
  const terminal = await openTerminal(page);

  const answers = await terminal.evaluate(({ terminal: open }) => {
    const heard: string[] = [];
    const listening = open.onData((data) => heard.push(data));

    open.write('\u001B[6n');
    listening.dispose();

    return heard;
  });

  expect(answers).toEqual(['\u001B[1;1R']);
});

test('a reset leaves only what is written after it, through a resize', async ({ page }) => {
  const terminal = await openTerminal(page);

  const shown = await terminal.evaluate(({ terminal: open }) => {
    open.write(Array.from({ length: 40 }, (_, line) => `old line ${line}\r\n`).join(''));
    open.write('\u001B[?1049h');
    open.reset();
    open.write('owner@host demo %');
    open.resize(60, 20);

    const { active } = open.buffer;

    return {
      type: active.type,
      lines: Array.from({ length: active.length }, (_, row) =>
        active.getLine(row)?.translateToString(true),
      ).filter(Boolean),
    };
  });

  expect(shown).toEqual({ type: 'normal', lines: ['owner@host demo %'] });
});

test('the wheel reaches a program that tracks the mouse', async ({ page }) => {
  const terminal = await openTerminal(page);

  const sent = await terminal.evaluateHandle(({ terminal: open }) => {
    const heard: string[] = [];

    open.onData((data) => heard.push(data));
    open.write('\u001B[?1049h\u001B[?1000h\u001B[?1006h');

    return heard;
  });

  await page.locator('canvas').hover({ position: { x: 5, y: 5 } });
  await page.mouse.wheel(0, 200);
  await expect.poll(() => sent.evaluate((heard) => heard.join(''))).toContain('\u001B[<65;1;1M');
});
