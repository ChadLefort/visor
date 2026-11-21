import { highlightLanguage } from '@visor/editor/code-view/highlight-language';
import { codeToTokens } from '@visor/editor/code-view/shiki';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';
import {
  type CodeHighlight,
  type CodeHighlightInput,
  CodeHighlightInputSchema,
} from '@visor/shared/code/highlight';
import { Hono } from 'hono';

import { type ApiEnv, jsonBody } from '@/lib/http/middleware.server';

/** Code colored by the same Shiki grammars and themes as the web's code view, as runs per line. */
export const highlightCode = async ({
  text,
  path = '',
  language,
  theme,
}: CodeHighlightInput & { theme: SyntaxTheme }): Promise<CodeHighlight> => {
  const lang = highlightLanguage(path, language);
  const { tokens, fg, bg } = await codeToTokens(text, { lang, theme });

  return {
    language: lang,
    theme,
    foreground: fg ?? '',
    background: bg ?? '',
    lines: tokens.map((line) =>
      line.map(({ content, color, fontStyle }) => ({
        text: content,
        ...(color ? { color } : {}),
        ...(fontStyle && fontStyle > 0 ? { style: fontStyle } : {}),
      })),
    ),
  };
};

// The text's characters, each escaped as JSON may, and room for the rest of the body.
const MAX_BODY_BYTES = 2 * 1024 * 1024;

/**
 * `POST /code/highlight`, which colors text in the owner's syntax theme unless it names another.
 * The text is only highlighted, never kept or logged.
 */
export const createHighlightRoutes = (syntax: () => Promise<SyntaxTheme>) =>
  new Hono<ApiEnv>().post(
    '/highlight',
    jsonBody(CodeHighlightInputSchema, {
      message: 'Send text to highlight, with its path or language.',
      limit: MAX_BODY_BYTES,
    }),
    async (c) => {
      const input = c.req.valid('json');

      return c.json(await highlightCode({ ...input, theme: input.theme ?? (await syntax()) }));
    },
  );
