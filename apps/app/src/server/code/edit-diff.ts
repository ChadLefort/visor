import { preloadMultiFileDiff, preloadPatchDiff } from '@pierre/diffs/ssr';
import { type EditDiffView, editDiffViews } from '@visor/editor/code-view/edit-diff';
import {
  type EditDiffInput,
  EditDiffInputSchema,
  MAX_EDIT_DIFF_LENGTH,
} from '@visor/shared/code/edit-diff';
import { EDITOR_API_PATHS } from '@visor/shared/code/paths';
import { Hono } from 'hono';
import { LRUCache } from 'lru-cache';

import { type ApiEnv, jsonBody } from '@/lib/http/middleware.server';

const render = async (view: EditDiffView) =>
  (view.kind === 'patch' ? await preloadPatchDiff(view) : await preloadMultiFileDiff(view))
    .prerenderedHTML;

// Recent answers, so a conversation opened again, or on another device, isn't colored twice.
// Bounded by how much HTML they hold, since one long edit outweighs many short ones.
const recent = new LRUCache<string, string[]>({
  maxSize: 16 * 1024 * 1024,
  sizeCalculation: (html) => html.reduce((sum, part) => sum + part.length, 0),
});

const length = ({ edits, patch }: EditDiffInput) =>
  patch?.length ?? edits.reduce((sum, edit) => sum + edit.before.length + edit.after.length, 0);

/** An edit's diffs drawn in the viewer's theme as the page draws them, or none for a long one. */
const editDiffHtml = async (input: EditDiffInput) => {
  if (length(input) > MAX_EDIT_DIFF_LENGTH) return undefined;

  const key = new Bun.CryptoHasher('sha256').update(JSON.stringify(input)).digest('base64url');
  const known = recent.get(key);

  if (known) return known;

  const html = await Promise.all(editDiffViews(input).map(render));

  recent.set(key, html);

  return html;
};

// The edits, their characters each escaped as JSON may, and room for the rest of the body.
const MAX_BODY_BYTES = 2 * 1024 * 1024;

/** `POST /code/edit-diff` draws a conversation's edit diff. Its text is only colored, never logged. */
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
