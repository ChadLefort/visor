import { highlightLanguage } from '@visor/editor/code-view/highlight-language';
import { createStreamTokenizer } from '@visor/editor/code-view/highlights';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';
import type { CodeFile } from '@visor/shared/code/code';
import { CodeHighlightInputSchema, MAX_HIGHLIGHT_LENGTH } from '@visor/shared/code/highlight';
import type { CodeHighlight } from '@visor/shared/code/highlight';
import { EDITOR_API_PATHS } from '@visor/shared/code/paths';
import { Hono } from 'hono';
import type { Context } from 'hono';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

type Highlighting = { text: string; path?: string; language?: string; theme: SyntaxTheme };

type Target = {
  text: string;
  language: ReturnType<typeof highlightLanguage>;
  theme: SyntaxTheme;
  etag: string;
};

type HighlightRuns = Pick<CodeHighlight, 'background' | 'colors' | 'lines'>;

export const highlightTarget = ({ text, path = '', language, theme }: Highlighting): Target => {
  const lang = highlightLanguage(path, language);

  const hash = new Bun.CryptoHasher('sha256')
    .update(`${theme}\0${lang}\0${text}`)
    .digest('base64url');

  return { text, language: lang, theme, etag: `"${hash}"` };
};

// Recent answers by ETag, so a file opened again, or on another device, isn't colored twice. Bounded
// by about how many bytes their runs take, since one large file outweighs many small ones.
const recent = new Map<string, { runs: HighlightRuns; bytes: number }>();
const inFlight = new Map<string, Promise<HighlightRuns>>();
const RECENT_BYTES = 16 * 1024 * 1024;
let recentBytes = 0;

const remember = (etag: string, runs: HighlightRuns) => {
  const bytes = runs.lines.reduce((sum, line) => sum + 8 + line.length * 12, 0);

  recent.set(etag, { runs, bytes });
  recentBytes += bytes;

  for (const [old, entry] of recent) {
    if (recentBytes <= RECENT_BYTES) {
      break;
    }

    recent.delete(old);
    recentBytes -= entry.bytes;
  }
};

const SLICE = 32_000;

const slices = (text: string) => {
  if (text.length <= SLICE) {
    return [text];
  }

  const found: string[] = [];
  let start = 0;

  while (start < text.length) {
    const cut = start + SLICE;

    if (cut >= text.length) {
      found.push(text.slice(start));
      break;
    }

    const newline = text.indexOf('\n', cut);

    if (newline < 0) {
      found.push(text.slice(start));
      break;
    }

    found.push(text.slice(start, newline + 1));
    start = newline + 1;
  }

  return found;
};

const tokenize = async ({
  text,
  language,
  theme,
}: Omit<Target, 'etag'>): Promise<HighlightRuns> => {
  const { tokenizer, foreground, background } = await createStreamTokenizer({
    lang: language,
    theme,
  });

  const colors: string[] = [foreground];
  const index = new Map<string, number>([[foreground.toLowerCase(), 0]]);
  const lines: HighlightRuns['lines'] = [];

  const colorOf = (color = foreground) => {
    const key = color.toLowerCase();
    const found = index.get(key);

    if (found !== undefined) {
      return found;
    }

    index.set(key, colors.length);
    colors.push(color);

    return colors.length - 1;
  };

  const pushLines = (
    tokenLines: readonly (readonly { content: string; color?: string; fontStyle?: number }[])[],
  ) => {
    for (const line of tokenLines) {
      lines.push(
        line.map(({ content, color, fontStyle }): [number, number] | [number, number, number] =>
          fontStyle && Number(fontStyle) > 0
            ? [content.length, colorOf(color), fontStyle]
            : [content.length, colorOf(color)],
        ),
      );
    }
  };

  try {
    for (const slice of slices(text)) {
      pushLines(tokenizer.pushCode(slice));
      await Bun.sleep(0);
    }

    pushLines(tokenizer.end());
  } finally {
    tokenizer.dispose();
  }

  return { background, colors, lines };
};

export const highlightCode = async (target: Target): Promise<CodeHighlight> => {
  const known = recent.get(target.etag);

  if (known) {
    recent.delete(target.etag);
    recent.set(target.etag, known);

    return { language: target.language, theme: target.theme, ...known.runs };
  }

  let running = inFlight.get(target.etag);

  if (!running) {
    running = tokenize({
      text: target.text,
      language: target.language,
      theme: target.theme,
    })
      .then((runs) => {
        remember(target.etag, runs);

        return runs;
      })
      .finally(() => {
        inFlight.delete(target.etag);
      });
    inFlight.set(target.etag, running);
  }

  const runs = await running;

  return { language: target.language, theme: target.theme, ...runs };
};

const QUICK_LENGTH = MAX_HIGHLIGHT_LENGTH;
const QUICK_WAIT_MS = 100;

export const withQuickColors = async (
  file: CodeFile,
  theme: SyntaxTheme | undefined,
  waitMs = QUICK_WAIT_MS,
): Promise<CodeFile> => {
  if (!theme || !('text' in file) || file.large || file.text.length > QUICK_LENGTH) {
    return file;
  }

  const coloring = highlightCode(highlightTarget({ text: file.text, path: file.path, theme }));

  const highlight = await Promise.race([
    coloring.catch(() => undefined),
    Bun.sleep(waitMs).then(() => undefined),
  ]);

  return highlight ? { ...file, highlight } : file;
};

// Private, and checked again each time: a match is answered 304 before anything is colored.
const answer = async (c: Context<ApiEnv>, target: Target) => {
  c.header('ETag', target.etag);
  c.header('Cache-Control', 'private, no-cache');

  if (c.req.header('If-None-Match') === target.etag) {
    return c.body(null, 304);
  }

  return c.json(await highlightCode(target));
};

const MAX_BODY_BYTES = 2 * 1024 * 1024;

/**
 * `POST /code/highlight` colors text sent to it, in the owner's syntax theme unless the request names
 * another. Text is only colored, never logged.
 */
export const createHighlightRoutes = (syntax: () => Promise<SyntaxTheme>) =>
  new Hono<ApiEnv>().post(
    EDITOR_API_PATHS.highlight,
    jsonBody(CodeHighlightInputSchema, {
      message: 'Send text to highlight, with its path or language.',
      limit: MAX_BODY_BYTES,
    }),
    async (c) => {
      const input = c.req.valid('json');

      return answer(c, highlightTarget({ ...input, theme: input.theme ?? (await syntax()) }));
    },
  );
