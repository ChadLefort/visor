import type { Page } from '@playwright/test';
import {
  EXTENSION_PICK_LIMITS,
  EXTENSION_PICKER_MS,
} from '@visor/shared/browser/browser-extension';
import { MAX_PICK_HTML } from '@visor/shared/browser/browser-pick';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

import { PickerResultSchema } from './picker-result';

const limits = JSON.stringify(EXTENSION_PICK_LIMITS);
const pickerPolicy = `{ maxHtml: ${MAX_PICK_HTML}, expiresAt: Date.now() + ${EXTENSION_PICKER_MS}, limits: ${limits} }`;

let built: Promise<{ picker: string; dom: string }> | undefined;

const injectedScripts = () =>
  (built ??= Bun.build({
    entrypoints: [
      new URL('./picker.ts', import.meta.url).pathname,
      new URL('./dom.ts', import.meta.url).pathname,
    ],
    target: 'browser',
    format: 'esm',
    minify: true,
  }).then(async ({ success, outputs }) => {
    const [picker, dom] = await Promise.all(
      ['/picker.js', '/dom.js'].map(async (name) =>
        outputs.find((output) => output.path.endsWith(name))?.text(),
      ),
    );

    if (!success || picker === undefined || dom === undefined) {
      throw new Error('Fixture bundle failed');
    }

    return { picker, dom };
  }));

const script = (text: string) =>
  new Response(text, { headers: { 'content-type': 'text/javascript' } });

/**
 * Opens `html` with the picker's functions on `window.injected`, each rebuilt from its own source as
 * `chrome.scripting.executeScript` sends it, so one that leans on anything outside itself fails.
 */
const openInjected = async (page: Page, html: string) => {
  const { picker, dom } = await injectedScripts();

  await fakeBackend(
    page,
    (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/injected/dom.js') return script(dom);

      if (pathname === '/injected/picker.js') return script(picker);

      return new Response(html, { headers: { 'content-type': 'text/html' } });
    },
    '**/injected/**',
  );
  await page.goto('/injected/page');
  await page.evaluate(`import('/injected/dom.js').then(module => module.prepareDomCapture({ scripting: { executeScript: async ({ func }) => { (0, eval)('(' + func.toString() + ')')(); return [{ frameId: 0, documentId: 'page' }]; } } }, 0)).then(() => import('/injected/picker.js')).then(module => {
    window.injected = Object.fromEntries(Object.entries(module).map(([key, value]) => [key, (0, eval)('(' + value.toString() + ')')]));
  })`);
};

const installPicker = (policy = pickerPolicy) =>
  `injected.installPicker(${JSON.stringify(crypto.randomUUID())}, ${policy});`;

const RECORD_RESULTS =
  'window.results = []; chrome.runtime = { sendMessage: async message => { results.push(message); return { ok: true }; } };';

const results = (page: Page) => page.evaluate('results.length');

const noDialog = (page: Page) => expect(page.locator('[role=dialog]')).toHaveCount(0);

test('bundled picker excludes private DOM data, ignores synthetic clicks, and cleans up', async ({
  page,
}) => {
  await openInjected(
    page,
    `<!doctype html><body style="margin:0"><div id="target" style="padding:40px;width:500px" data-token="attribute-secret" onclick="window.clicked = true">
    Public label<a href="https://source.test/path?token=url-secret#secret">Public link</a>
    <input value="input-secret" autocomplete="password"><textarea>textarea-secret</textarea>
    <div contenteditable>editable-secret</div><span hidden>hidden-secret</span>
    <span style="display:none">display-secret</span><span style="visibility:hidden">visibility-secret</span>
    <span style="opacity:0">opacity-secret</span>
    <span style="position:absolute;left:-9999px">offscreen-secret</span>
    <span style="clip-path:inset(100%)">clip-secret</span>
    <div style="clip-path:inset(100%)"><span style="clip-path:none">ancestor-clip-secret</span></div>
    <div style="position:relative;width:2px;height:2px;overflow:hidden"><span style="position:absolute;left:100px;white-space:nowrap">overflow-secret</span></div>
    <div style="width:2px;height:2px;overflow:hidden"><span>partially-clipped-secret</span></div>
    <div style="position:absolute;clip:rect(0px,0px,0px,0px)"><span>rect-secret</span></div>
    <span style="display:block;text-indent:-9999px">indent-secret</span>
    <span style="opacity:0.001">faint-secret</span>
    <script type="text/plain">script-secret</script><style>/* style-secret */</style>
    <iframe srcdoc="iframe-secret"></iframe><span>${'Public '.repeat(300)}</span>
  </div></body>`,
  );
  // A script's click, which the picker must not take for the person's.
  await page.evaluate(
    `${RECORD_RESULTS} window.initialChildren = document.documentElement.children.length; ${installPicker()} document.querySelector('#target').dispatchEvent(new MouseEvent('click', { bubbles: true }));`,
  );
  expect(await results(page)).toBe(0);
  await page.evaluate('window.clicked = false');
  await page.mouse.click(5, 5);
  await expect.poll(() => results(page)).toBe(1);

  const message = PickerResultSchema.parse(await page.evaluate('results[0]'));

  expect(message.result).not.toBeNull();
  expect(JSON.stringify(message.result)).not.toContain('secret');
  expect(message.result?.element.html).not.toMatch(
    /input|textarea|contenteditable|script|style|iframe|onclick|href|data-token/,
  );
  expect(message.result?.element.text).toContain('Public');
  expect(message.result?.element.html.length).toBeLessThanOrEqual(1500);
  expect(message.result?.element.text.length).toBeLessThanOrEqual(200);
  expect(await page.evaluate('document.documentElement.children.length === initialChildren')).toBe(
    true,
  );
  expect(await page.evaluate('window.clicked')).not.toBe(true);
  await page.evaluate(installPicker());
  await page.keyboard.press('Escape');
  await expect.poll(() => results(page)).toBe(2);
  expect(await page.evaluate('results[1].result')).toBeNull();
  expect(await page.evaluate('document.documentElement.children.length === initialChildren')).toBe(
    true,
  );
});

test('keyboard activation picks the focused control without activating the page', async ({
  page,
}) => {
  await openInjected(
    page,
    '<!doctype html><button id="target" onclick="window.activated = true">Keyboard target</button>',
  );
  await page.evaluate(`${RECORD_RESULTS} ${installPicker()}`);
  await page.keyboard.press('Tab');
  await expect(page.locator('#target')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => results(page)).toBe(1);

  const result = PickerResultSchema.parse(await page.evaluate('window.results[0]'));

  expect(result.result?.element.text).toBe('Keyboard target');
  expect(result.result?.element.selector).toMatch(/button:nth-of-type\(1\)$/);
  expect(await page.evaluate('Boolean(window.activated)')).toBe(false);
  await noDialog(page);
});

for (const outcome of ['confirmed', 'refused', 'refused with a reason', 'transport failure']) {
  test(`picker releases the page before delivery and reports ${outcome} without blocking or replaying`, async ({
    page,
  }) => {
    await openInjected(page, '<!doctype html><button>Public target</button>');
    await page.evaluate(`
      window.sent = 0;
      chrome.runtime = { sendMessage: () => { sent++; return new Promise((resolve, reject) => { window.fixtureConfirm = resolve; window.fail = reject; }); } };
      ${installPicker()}
    `);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate('sent')).toBe(1);
    await noDialog(page);
    await page.evaluate(
      outcome === 'transport failure'
        ? 'fail(new Error("Worker unavailable"))'
        : outcome === 'refused with a reason'
          ? 'fixtureConfirm({ ok: false, error: "The draft is full." })'
          : `fixtureConfirm({ ok: ${outcome === 'confirmed'} })`,
    );

    if (outcome === 'confirmed') {
      await noDialog(page);
    } else {
      const status = page.locator('[role=status]');

      await expect(status).toContainText(
        outcome === 'refused with a reason' ? 'The draft is full.' : 'not confirmed',
      );
      await noDialog(page);
      await expect(status).toHaveCSS('pointer-events', 'none');
      await page.evaluate(
        'window.activated = false; document.querySelector("button").onclick = () => { window.activated = true; }',
      );
      await page.locator('button').focus();
      await page.keyboard.press('Enter');
      expect(await page.evaluate('window.activated')).toBe(true);
      expect(
        await page.evaluate(
          'document.elementFromPoint(20, 15) === document.querySelector("button")',
        ),
      ).toBe(true);
    }

    expect(await page.evaluate('sent')).toBe(1);
  });
}

test('a late picker injection expires against the worker deadline', async ({ page }) => {
  await openInjected(page, '<!doctype html><button>Public target</button>');
  await page.evaluate(
    `${RECORD_RESULTS} ${installPicker(`{ maxHtml: ${MAX_PICK_HTML}, expiresAt: Date.now() - 1, limits: ${limits} }`)}`,
  );
  await expect.poll(() => results(page)).toBe(1);
  expect(await page.evaluate('results[0].result')).toBeNull();
  await noDialog(page);
});

test('mouse selection restores the previous focus before delivery completes', async ({ page }) => {
  await openInjected(
    page,
    '<!doctype html><button id="previous">Previous</button><div style="position:absolute;top:100px;left:0;width:200px;height:100px">Public target</div>',
  );
  await page.locator('#previous').focus();
  await page.evaluate(
    `chrome.runtime = { sendMessage: () => new Promise(resolve => { window.fixtureConfirm = resolve; }) }; ${installPicker()}`,
  );
  await page.mouse.click(5, 105);
  await expect.poll(() => page.evaluate('typeof fixtureConfirm')).toBe('function');
  await expect(page.locator('#previous')).toBeFocused();
  await page.evaluate('fixtureConfirm({ ok: true })');
  await noDialog(page);
  await expect(page.locator('#previous')).toBeFocused();
});

for (const input of ['Enter', 'click']) {
  test(`page ${input} works after selection while delivery is pending`, async ({ page }) => {
    await openInjected(
      page,
      '<!doctype html><button id="target" onclick="window.activations++">Public target</button>',
    );
    await page.evaluate(`
      window.activations = 0;
      window.sent = 0;
      chrome.runtime = { sendMessage: () => { sent++; return new Promise(resolve => { window.fixtureConfirm = resolve; }); } };
      ${installPicker()}
    `);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate('sent')).toBe(1);
    expect(await page.evaluate('activations')).toBe(0);

    if (input === 'Enter') {
      await page.locator('#target').focus();
      await page.keyboard.press('Enter');
    } else {
      await page.mouse.click(20, 15);
    }

    expect(await page.evaluate('activations')).toBe(1);
    expect(await page.evaluate('sent')).toBe(1);
    await page.keyboard.press('Escape');
    await noDialog(page);
    await page.evaluate('fixtureConfirm({ ok: false }); Promise.resolve()');
    await noDialog(page);
    expect(await page.evaluate('sent')).toBe(1);
  });
}
