import type { ExtensionControlOutput } from '@visor/shared/browser/browser-extension-control';

import { expect, test } from './loaded-control.fixture';

test.use({ viewport: { width: 800, height: 600 } });

const node = (output: ExtensionControlOutput, label: string) => {
  if (output.type !== 'text') throw new Error(`Expected snapshot, got ${JSON.stringify(output)}`);

  const content = JSON.parse(output.text) as { content: string[] };
  const line = content.content.find((entry) => entry.endsWith(JSON.stringify(label)));
  const match = line?.match(/^\[(p\d+e\d+)\]/);

  if (!match?.[1]) throw new Error(`Missing ${label}: ${output.text}`);

  return match[1];
};

const uncertainOrText = (output: ExtensionControlOutput) =>
  output.type === 'text' || (output.type === 'error' && output.code === 'uncertain');

// Each command goes out at the extension's next five-second poll, as from Visor, so a test sends a
// few at most.

test('restarting the real extension worker never restores control', async ({
  context,
  control: f,
}) => {
  await f.send({ action: 'set-control', tabId: f.tabId, enabled: true });
  expect(await f.command({ type: 'snapshot' })).toMatchObject({ type: 'text' });

  const session = await context.newCDPSession(f.popup);

  await session.send('ServiceWorker.enable');
  await session.send('ServiceWorker.stopAllWorkers');
  await session.detach();
  expect(await f.send({ action: 'status', tabId: f.tabId })).toMatchObject({
    state: { binding: { tabId: f.tabId }, control: { enabled: false, status: 'off' } },
  });

  const before = f.broker.grantId;

  await f.broker.queue({ type: 'snapshot' });
  expect(await f.send({ action: 'set-control', tabId: f.tabId, enabled: true })).toMatchObject({
    ok: true,
  });

  const after = f.broker.grantId;

  expect(after).not.toBe(before);

  // The new grant polls again a whole interval after it starts, by when a grant the restarted
  // worker had brought back, on the same timer, would have polled too.
  const first = f.broker.polls.length;

  await f.broker.arrived('control-poll', first + 2);
  expect(f.broker.polls.slice(first)).toMatchObject([
    { grantId: after, command: null },
    { grantId: after, command: null },
  ]);
  expect(f.broker.results).toHaveLength(1);
});

test('loaded MV3 worker snapshots no private DOM values, and a number outlives a click', async ({
  control: f,
}) => {
  expect(await f.send({ action: 'status', tabId: f.tabId })).toMatchObject({
    state: { control: { enabled: false } },
  });
  expect(await f.send({ action: 'set-control', tabId: f.tabId, enabled: true })).toMatchObject({
    ok: true,
  });

  const snapshot = await f.command({ type: 'snapshot' });

  expect(JSON.stringify(snapshot)).not.toContain('secret');
  expect(JSON.stringify(snapshot)).toContain('Public fixture');
  expect(await f.command({ type: 'click', node: node(snapshot, 'Increment') })).toMatchObject({
    type: 'text',
  });
  expect(await f.source.evaluate('window.count')).toBe(1);
  expect(await f.command({ type: 'click', node: node(snapshot, 'Increment') })).toMatchObject({
    type: 'text',
  });
  expect(await f.source.evaluate('window.count')).toBe(2);
});

test('loaded worker fills a whole form from one snapshot, each with one input and change event', async ({
  control: f,
}) => {
  await f.send({ action: 'set-control', tabId: f.tabId, enabled: true });

  const fields = await f.command({ type: 'snapshot' });

  expect(
    await f.command({ type: 'fill', node: node(fields, 'Ordinary field'), text: 'fixture value' }),
  ).toMatchObject({ type: 'text' });
  expect(await f.source.locator('input[name="text"]').inputValue()).toBe('fixture value');
  expect(await f.source.evaluate('[window.inputs, window.changes]')).toEqual([1, 1]);

  await f.source.evaluate(() => {
    document.body.append('Saved a draft');
    scrollTo(0, 1500);
  });
  expect(
    await f.command({ type: 'fill', node: node(fields, 'Notes'), text: 'ordinary notes' }),
  ).toMatchObject({ type: 'text' });
  expect(await f.source.locator('textarea').inputValue()).toBe('ordinary notes');
});

test('loaded worker refuses an element that became another or was disabled since the snapshot', async ({
  control: f,
}) => {
  await f.send({ action: 'set-control', tabId: f.tabId, enabled: true });

  const stale = await f.command({ type: 'snapshot' });

  await f.source
    .locator('button')
    .first()
    .evaluate((element) => {
      element.setAttribute('aria-label', 'Delete everything');
    });
  expect(await f.command({ type: 'click', node: node(stale, 'Increment') })).toEqual({
    type: 'error',
    code: 'changed',
  });
  await f.source.locator('button[type="submit"]').evaluate((element) => {
    element.setAttribute('disabled', '');
  });
  expect(await f.command({ type: 'submit', node: node(stale, 'Submit') })).toEqual({
    type: 'error',
    code: 'disabled',
  });
  expect(f.submitted()).toBe(0);
  expect(await f.source.evaluate('window.count')).toBe(0);
});

test('loaded worker submits a form and keeps control', async ({ control: f }) => {
  await f.send({ action: 'set-control', tabId: f.tabId, enabled: true });

  const form = await f.command({ type: 'snapshot' });

  expect(await f.command({ type: 'submit', node: node(form, 'Submit') })).toMatchObject({
    type: 'text',
  });
  await f.source.waitForFunction(() => location.pathname === '/submitted');
  expect(f.submitted()).toBe(1);
  expect(await f.send({ action: 'status', tabId: f.tabId })).toMatchObject({
    state: { control: { enabled: true } },
  });
});

test('loaded worker expires refs on same-origin navigation', async ({ control: f }) => {
  await f.send({ action: 'set-control', tabId: f.tabId, enabled: true });

  const before = await f.command({ type: 'snapshot' });
  const url = new URL('/next', f.source.url());

  expect(await f.command({ type: 'navigate', url: url.href })).toMatchObject({ type: 'text' });
  await f.source.waitForFunction(() => location.pathname === '/next');
  expect(await f.command({ type: 'click', node: node(before, 'Increment') })).toEqual({
    type: 'error',
    code: 'stale',
  });
  expect(await f.source.evaluate('window.count')).toBe(0);
});

test('loaded worker scrolls the page without a snapshot first', async ({ control: f }) => {
  await f.send({ action: 'set-control', tabId: f.tabId, enabled: true });
  expect(await f.command({ type: 'scroll', x: 0, y: 200 })).toMatchObject({ type: 'text' });
  expect(await f.source.evaluate('scrollY')).toBe(200);
});

test('loaded worker revokes control when the page leaves its origin', async ({ control: f }) => {
  await f.send({ action: 'set-control', tabId: f.tabId, enabled: true });

  const leaving = await f.command({ type: 'snapshot' });
  const { outcome } = await f.broker.queue({ type: 'click', node: node(leaving, 'Leave origin') });

  await f.source.waitForFunction(() => location.hostname === '127.0.0.1');
  expect(uncertainOrText(await outcome)).toBe(true);
  expect(await f.send({ action: 'status', tabId: f.tabId })).toMatchObject({
    state: { binding: null, control: { enabled: false } },
  });
  expect(await f.send({ action: 'set-control', tabId: f.tabId, enabled: true })).toMatchObject({
    ok: false,
  });
});

test('a mutation queued in a paused renderer cannot execute after its command deadline', async ({
  context,
  control: f,
}) => {
  const session = await context.newCDPSession(f.source);

  try {
    await f.send({ action: 'set-control', tabId: f.tabId, enabled: true });

    const snapshot = await f.command({ type: 'snapshot' });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));

    await worker.evaluate(`{
        const paused = Promise.withResolvers();
        const execute = chrome.scripting.executeScript.bind(chrome.scripting);
        globalThis.fixtureQueued = false;
        globalThis.fixturePaused = paused.resolve;
        chrome.scripting.executeScript = async (injection) => {
          if (injection.args?.[0]?.action?.type === 'click') {
            globalThis.fixtureQueued = true;
            await paused.promise;
          }
          return execute(injection);
        };
      }`);
    await session.send('Debugger.enable');

    const click = await f.broker.queue({ type: 'click', node: node(snapshot, 'Increment') });

    await expect.poll(() => worker.evaluate('globalThis.fixtureQueued === true')).toBe(true);
    await session.send('Debugger.pause');
    await worker.evaluate('globalThis.fixturePaused()');
    // The broker gives the click up at its deadline, nine seconds after it was sent, while the
    // paused renderer still holds it.
    expect(await click.outcome).toEqual({ type: 'error', code: 'uncertain' });
    await session.send('Debugger.resume');
    await f.broker.arrived('control-result', 2);
    expect(await f.source.evaluate('window.count')).toBe(0);
    expect(f.broker.results[1]).toMatchObject({
      output: { type: 'error', code: 'refused' },
      acknowledged: false,
    });
  } finally {
    await session.send('Debugger.resume').catch(() => {});
    await session.detach();
  }
});

test.describe('on a Retina screen', () => {
  test.use({ deviceScaleFactor: 2 });

  test('agent screenshot downsamples a high-entropy viewport within the result budget', async ({
    control: f,
  }) => {
    await f.source.evaluate(() => {
      const canvas = document.createElement('canvas');

      canvas.width = 1600;
      canvas.height = 1200;
      canvas.style.cssText = 'position:fixed;inset:0;width:800px;height:600px';
      document.body.replaceChildren(canvas);

      const context = canvas.getContext('2d');

      if (!context) throw new Error('Missing fixture canvas');

      const image = context.createImageData(canvas.width, canvas.height);
      let seed = 127;

      for (let index = 0; index < image.data.length; index += 4) {
        for (let channel = 0; channel < 3; channel++) {
          seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
          image.data[index + channel] = seed >>> 24;
        }

        image.data[index + 3] = 255;
      }

      context.putImageData(image, 0, 0);
    });
    await f.source.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        }),
    );

    // Through CDP, so the extension's own captures, two a second at most, are all its own.
    const original = await f.source.screenshot();

    expect(original.toString('base64').length).toBeGreaterThan(2_000_000);
    await f.send({ action: 'set-control', tabId: f.tabId, enabled: true });

    const result = await f.command({ type: 'screenshot' });

    if (result.type !== 'image') throw new Error(JSON.stringify(result));

    expect(result.data.length).toBeLessThanOrEqual(2_000_000);

    const png = Buffer.from(result.data, 'base64');
    const width = png.readUInt32BE(16);
    const height = png.readUInt32BE(20);

    expect(width).toBeGreaterThanOrEqual(700);
    expect(width).toBeLessThan(1600);
    expect(width / height).toBeCloseTo(4 / 3, 2);
  });
});
