import { highlightLanguage } from '@visor/editor/code-view/highlight-language';
import { codeToTokens } from '@visor/editor/code-view/shiki';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';
import type { CodeFile } from '@visor/shared/code/code';
import {
  type CodeHighlight,
  CodeHighlightInputSchema,
  CodeHighlightQuerySchema,
  MAX_HIGHLIGHT_LENGTH,
} from '@visor/shared/code/highlight';
import { WorkflowControlError } from '@visor/shared/responses';
import { type Context, Hono } from 'hono';

import { type ApiEnv, jsonBody, queryOf } from '@/lib/http/middleware.server';

type Highlighting = { text: string; path?: string; language?: string; theme: SyntaxTheme };

type Highlighted = { etag: string; highlight: CodeHighlight };

// Recent answers by their ETag, so a file opened again, or on another device, isn't colored twice.
const recent = new Map<string, CodeHighlight>();
const RECENT = 200;

/** Code colored by the same Shiki grammars and themes as the web's code view, as compact runs. */
export const highlightCode = async ({
  text,
  path = '',
  language,
  theme,
}: Highlighting): Promise<Highlighted> => {
  const lang = highlightLanguage(path, language);
  const etag = `"${new Bun.CryptoHasher('sha256').update(`${theme}\0${lang}\0${text}`).digest('base64url')}"`;
  const known = recent.get(etag);

  if (known) {
    recent.delete(etag);
    recent.set(etag, known);

    return { etag, highlight: known };
  }

  const { tokens, fg, bg } = await codeToTokens(text, { lang, theme });
  const colors = [fg ?? ''];
  const index = new Map(colors.map((color, at) => [color.toLowerCase(), at]));

  const colorOf = (color = '') => {
    const key = color.toLowerCase() || colors[0]?.toLowerCase() || '';
    const found = index.get(key);

    if (found !== undefined) return found;

    index.set(key, colors.length);
    colors.push(color);

    return colors.length - 1;
  };

  const highlight: CodeHighlight = {
    language: lang,
    theme,
    background: bg ?? '',
    colors,
    lines: tokens.map((line) =>
      line.map(({ content, color, fontStyle }): [number, number] | [number, number, number] =>
        fontStyle && fontStyle > 0
          ? [content.length, colorOf(color), fontStyle]
          : [content.length, colorOf(color)],
      ),
    ),
  };

  recent.set(etag, highlight);

  for (const old of recent.keys()) {
    if (recent.size <= RECENT) break;

    recent.delete(old);
  }

  return { etag, highlight };
};

// Private, and checked again each time, which a match answers with 304 and no body.
const answer = (c: Context<ApiEnv>, { etag, highlight }: Highlighted) => {
  c.header('ETag', etag);
  c.header('Cache-Control', 'private, no-cache');

  return c.req.header('If-None-Match') === etag ? c.body(null, 304) : c.json(highlight);
};

// The text, its characters each escaped as JSON may, and room for the rest of the body.
const MAX_BODY_BYTES = 2 * 1024 * 1024;

/**
 * `POST /code/highlight` colors text sent to it; `GET /code/highlight` colors a code folder's file as
 * it is on disk, through the same checks as reading it. Either uses the owner's syntax theme unless
 * the request names another. Text is only colored, never logged.
 */
export const createHighlightRoutes = (
  syntax: () => Promise<SyntaxTheme>,
  file: (folder: string, path: string) => Promise<CodeFile>,
) =>
  new Hono<ApiEnv>()
    .post(
      '/highlight',
      jsonBody(CodeHighlightInputSchema, {
        message: 'Send text to highlight, with its path or language.',
        limit: MAX_BODY_BYTES,
      }),
      async (c) => {
        const input = c.req.valid('json');

        return answer(c, await highlightCode({ ...input, theme: input.theme ?? (await syntax()) }));
      },
    )
    .get('/highlight', queryOf(CodeHighlightQuerySchema), async (c) => {
      const { folder, path, theme } = c.req.valid('query');
      const read = await file(folder, path);

      if (!('text' in read) || read.text.length > MAX_HIGHLIGHT_LENGTH)
        throw new WorkflowControlError('invalid-request', 'This file is too large to highlight.');

      const colored = await highlightCode({
        text: read.text,
        path,
        theme: theme ?? (await syntax()),
      });

      return answer(c, {
        ...colored,
        highlight: { ...colored.highlight, revision: read.revision },
      });
    });
