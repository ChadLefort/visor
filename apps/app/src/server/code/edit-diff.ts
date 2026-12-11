import type * as DiffSsr from '@pierre/diffs/ssr';
import type * as EditDiffModule from '@visor/editor/code-view/edit-diff';
import { EditDiffInputSchema, MAX_EDIT_DIFF_LENGTH } from '@visor/shared/code/edit-diff';
import type { EditDiffInput } from '@visor/shared/code/edit-diff';
import { EDITOR_API_PATHS } from '@visor/shared/code/paths';
import { Hono } from 'hono';
import { LRUCache } from 'lru-cache';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

let diffSsr: Promise<typeof DiffSsr> | undefined;
let editDiffModule: Promise<typeof EditDiffModule> | undefined;

const loadDiffSsr = () => (diffSsr ??= import('@pierre/diffs/ssr'));
const loadEditDiff = () => (editDiffModule ??= import('@visor/editor/code-view/edit-diff'));

const render = async (view: EditDiffModule.EditDiffView) => {
  const { preloadMultiFileDiff, preloadPatchDiff } = await loadDiffSsr();

  return (view.kind === 'patch' ? await preloadPatchDiff(view) : await preloadMultiFileDiff(view))
    .prerenderedHTML;
};

// Recent answers, so a conversation opened again, or on another device, isn't colored twice.
// Bounded by how much HTML they hold, since one long edit outweighs many short ones.
const recent = new LRUCache<string, string[]>({
  maxSize: 8 * 1024 * 1024,
  sizeCalculation: (html) => html.reduce((sum, part) => sum + part.length * 2, 1),
});

const length = ({ edits, patch }: EditDiffInput) =>
  patch?.length ?? edits.reduce((sum, edit) => sum + edit.before.length + edit.after.length, 0);

const editDiffHtml = async (input: EditDiffInput) => {
  if (length(input) > MAX_EDIT_DIFF_LENGTH) return undefined;

  const key = new Bun.CryptoHasher('sha256').update(JSON.stringify(input)).digest('base64url');
  const known = recent.get(key);

  if (known) return known;

  const { editDiffViews } = await loadEditDiff();
  const html = await Promise.all(editDiffViews(input).map(render));

  recent.set(key, html);

  return html;
};

const MAX_BODY_BYTES = 2 * 1024 * 1024;

export const createEditDiffRoutes = () =>
  new Hono<ApiEnv>().post(
    EDITOR_API_PATHS.editDiff,
    jsonBody(EditDiffInputSchema, {
      message: 'Send the edit to draw, with its path and theme.',
      limit: MAX_BODY_BYTES,
    }),
    async (c) => {
      const html = await editDiffHtml(c.req.valid('json'));

      return c.json(html ? { html } : {});
    },
  );
