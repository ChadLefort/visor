import { ExtensionPickSchema } from '@visor/shared/browser-extension';
import type { BrowserPick } from '@visor/shared/browser-pick';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';
import * as z from 'zod/mini';

const ResultSchema = z.union([
  z.object({
    ok: z.literal(true),
    pick: ExtensionPickSchema,
    unchanged: z.boolean(),
    width: z.number(),
    height: z.number(),
    pixels: z.array(z.number()),
  }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);

let worker: Promise<string> | undefined;

// The capture runs in a worker, as it does in the extension's, where there's no document.
const workerScript = () =>
  (worker ??= Bun.build({
    entrypoints: [new URL('./crop.browser.fixture.ts', import.meta.url).pathname],
    target: 'browser',
    format: 'esm',
  }).then((built) => {
    if (!built.success || !built.outputs[0]) throw new Error('Fixture bundle failed');

    return built.outputs[0].text();
  }));

const expectedPixels = (x: number, y: number, width: number, height: number) =>
  Array.from({ length: width * height }, (_, index) => {
    const px = x + (index % width);
    const py = y + Math.floor(index / width);

    return [px, py, px + py, 255];
  }).flat();

// The bounds maths is in crop.test.ts; this proves Chrome's canvas crops and encodes those pixels.
test('element capture crops high-DPI pixels outward and preserves metadata with translated CSS bounds', async ({
  page,
}) => {
  const script = await workerScript();

  await fakeBackend(
    page,
    () => new Response(script, { headers: { 'content-type': 'text/javascript' } }),
    '**/crop.js',
  );
  // Any page on the fixture server, which is all the worker needs.
  await page.goto('/crop');

  const box: BrowserPick['box'] = { x: 1.25, y: 0.75, width: 2.1, height: 1.5 };

  const result = ResultSchema.parse(
    await page.evaluate(
      (message) =>
        new Promise((resolve, reject) => {
          const capture = new Worker('/crop.js', { type: 'module' });

          capture.onmessage = (event) => {
            capture.terminate();
            resolve(event.data);
          };
          capture.onerror = (event) => {
            capture.terminate();
            reject(new Error(event.message));
          };
          capture.postMessage(message);
        }),
      { box, pixels: { width: 12, height: 8 } },
    ),
  );

  if (!result.ok) throw new Error(result.error);

  expect(result.width).toBe(5);
  expect(result.height).toBe(4);
  expect(result.pixels).toEqual(expectedPixels(2, 1, 5, 4));
  expect(result.pick.size).toEqual({ width: 2.5, height: 2 });
  expect(result.pick.box).toMatchObject({ x: 0.25, y: 0.25, height: 1.5 });
  expect(result.pick.box?.width).toBeCloseTo(2.1);
  expect(result.pick.element).toEqual({
    selector: 'main > button.save',
    html: '<button class="save">Save</button>',
    text: 'Save',
    styles: { color: 'rgb(0, 0, 0)' },
  });
  expect(result.unchanged).toBe(false);
});
