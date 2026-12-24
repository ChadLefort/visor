import type * as HighlightLanguage from '@visor/editor/code-view/highlight-language';
import type * as Highlights from '@visor/editor/code-view/highlights';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';
import type { CodeFile } from '@visor/shared/code/code';
import { CodeHighlightInputSchema, MAX_HIGHLIGHT_LENGTH } from '@visor/shared/code/highlight';
import type { CodeHighlight } from '@visor/shared/code/highlight';
import { EDITOR_API_PATHS } from '@visor/shared/code/paths';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { LRUCache } from 'lru-cache';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { within } from '~/server/cache/promises';

type Highlighting = { text: string; path?: string; language?: string; theme: SyntaxTheme };

type Target = {
  text: string;
  language: ReturnType<typeof HighlightLanguage.highlightLanguage>;
  theme: SyntaxTheme;
  etag: string;
};

type HighlightRuns = Pick<CodeHighlight, 'background' | 'colors' | 'lines' | 'text'>;

let languageModule: Promise<typeof HighlightLanguage> | undefined;

const loadHighlightLanguage = () =>
  (languageModule ??= import('@visor/editor/code-view/highlight-language'));

const highlightTarget = async ({
  text,
  path = '',
  language,
  theme,
}: Highlighting): Promise<Target> => {
  const { highlightLanguage } = await loadHighlightLanguage();
  const lang = highlightLanguage(path, language);

  const { style } = await (await loadHighlights()).loadHighlightTheme(theme);

  const hash = new Bun.CryptoHasher('sha256')
    .update(`${JSON.stringify(style)}\0${lang}\0${text}`)
    .digest('base64url');

  return { text, language: lang, theme, etag: `"${hash}"` };
};

// oxlint-disable-next-line visor/comments -- lru-cache rejects zero sizes
// lru-cache rejects a size of 0, which text with no lines would otherwise give.
const recent = new LRUCache<string, HighlightRuns>({
  maxSize: 8 * 1024 * 1024,
  sizeCalculation: (runs) =>
    runs.lines.reduce((sum, line) => sum + 8 + line.length * 12, 1 + (runs.text?.length ?? 0) * 2),
});

let highlightsModule: Promise<typeof Highlights> | undefined;

const loadHighlights = () => (highlightsModule ??= import('@visor/editor/code-view/highlights'));

const inFlight = new Map<string, Promise<HighlightRuns>>();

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

const ESC = String.fromCharCode(0x1b);

// oxlint-disable-next-line visor/comments -- @pierre/highlights keeps an ESC that starts no sequence it knows
// Pierre leaves an ESC that starts no sequence in the text, so it goes here, as the clients drop it.
const visibleLines = <Token extends { content: string }>(
  tokenLines: readonly (readonly Token[])[],
) =>
  tokenLines.map((line) =>
    line.flatMap((token) => {
      if (!token.content.includes(ESC)) return [token];

      const content = token.content.replaceAll(ESC, '');

      return content ? [{ ...token, content }] : [];
    }),
  );

const tokenize = async ({
  text,
  language,
  theme,
}: Omit<Target, 'etag'>): Promise<HighlightRuns> => {
  const { createStreamTokenizer, tokenPacker } = await loadHighlights();

  const { tokenizer, foreground, background } = await createStreamTokenizer({
    lang: language,
    theme,
  });

  const { colors, packTokenLines } = tokenPacker(foreground);
  const lines: HighlightRuns['lines'] = [];
  const terminal = language === 'ansi';
  const shown: string[] = [];

  const pack = (tokenLines: ReturnType<typeof tokenizer.end>) => {
    const visible = terminal ? visibleLines(tokenLines) : tokenLines;

    for (const line of packTokenLines(visible)) lines.push(line);

    if (!terminal) return;

    for (const line of visible) shown.push(line.map(({ content }) => content).join(''));
  };

  try {
    const chunks = slices(text);

    for (let index = 0; index < chunks.length; index += 1) {
      const chunk = chunks[index];

      if (chunk === undefined) continue;

      if (index > 0) {
        await new Promise((resolve) => {
          setImmediate(resolve);
        });
      }

      pack(tokenizer.pushCode(chunk));
    }

    pack(tokenizer.end());
  } finally {
    tokenizer.dispose();
  }

  return terminal
    ? { background, colors, lines, text: shown.join('\n') }
    : { background, colors, lines };
};

const highlightCode = async (target: Target): Promise<CodeHighlight> => {
  const known = recent.get(target.etag);

  if (known) {
    return { language: target.language, theme: target.theme, ...known };
  }

  let running = inFlight.get(target.etag);

  if (!running) {
    running = tokenize({
      text: target.text,
      language: target.language,
      theme: target.theme,
    })
      .then((runs) => {
        recent.set(target.etag, runs);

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

  const coloring = highlightTarget({ text: file.text, path: file.path, theme }).then(highlightCode);

  const highlight = await within(
    coloring.catch(() => undefined),
    waitMs,
    undefined,
  );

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

      return answer(c, await highlightTarget({ ...input, theme: input.theme ?? (await syntax()) }));
    },
  );
