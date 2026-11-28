import { expect, test } from 'bun:test';

import { MAX_EDIT_DIFF_LENGTH } from '@visor/shared/code/edit-diff';

import { mountRoutes } from '~/lib/http/routes.fixture';

import { createEditDiffRoutes } from './edit-diff';

const PATCH = [
  'diff --git a/src/cart.ts b/src/cart.ts',
  '--- a/src/cart.ts',
  '+++ b/src/cart.ts',
  '@@ -1,1 +1,1 @@',
  '-export const limit = 20;',
  '+export const ceiling = 30;',
  '',
].join('\n');

const draw = async (body: Record<string, unknown>) => {
  const response = await mountRoutes('/api/code', createEditDiffRoutes()).request(
    '/api/code/edit-diff',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        path: 'src/cart.ts',
        edits: [],
        theme: 'one-dark-pro',
        themeType: 'dark',
        ...body,
      }),
    },
  );

  expect(response.status).toBe(200);

  return ((await response.json()) as { html?: string[] }).html;
};

test("draws a patch as one diff, in the viewer's theme", async () => {
  const dark = await draw({ patch: PATCH });
  const light = await draw({ patch: PATCH, theme: 'one-light', themeType: 'light' });

  expect(dark).toHaveLength(1);
  expect(dark?.[0]).toContain('ceiling');
  expect(light?.[0]).toContain('ceiling');
  expect(light?.[0]).not.toBe(dark?.[0]);
});

test('draws each replacement on its own without a patch', async () => {
  const html = await draw({
    edits: [
      { before: 'const a = 1;', after: 'const a = 2;' },
      { before: 'const b = 1;', after: 'const b = 3;' },
    ],
  });

  expect(html).toHaveLength(2);
  expect(html?.[1]).toContain('3');
});

test('leaves an edit too long to color here for the page to color', async () => {
  const long = 'x'.repeat(MAX_EDIT_DIFF_LENGTH);

  expect(await draw({ edits: [{ before: long, after: `${long}y` }] })).toBeUndefined();
});
