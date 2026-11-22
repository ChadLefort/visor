import { highlightLanguage } from '@visor/editor/code-view/highlight-language';
import { codeToTokens } from '@visor/editor/code-view/shiki';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';
import type { CodeFile } from '@visor/shared/code/code';
import { type CodeHighlight, CodeHighlightInputSchema } from '@visor/shared/code/highlight';
import { EDITOR_API_PATHS } from '@visor/shared/code/paths';
import { type Context, Hono } from 'hono';

import { type ApiEnv, jsonBody } from '@/lib/http/middleware.server';

type Highlighting = { text: string; path?: string; language?: string; theme: SyntaxTheme };

type Target = {
  text: string;
  language: ReturnType<typeof highlightLanguage>;
  theme: SyntaxTheme;
  etag: string;
};

type HighlightRuns = Pick<CodeHighlight, 'background' | 'colors' | 'lines'>;

/** What a highlight is asked for, and the ETag that names it, worked out before any coloring. */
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
const RECENT_BYTES = 16 * 1024 * 1024;
let recentBytes = 0;

const remember = (etag: string, runs: HighlightRuns) => {
  const bytes = runs.lines.reduce((sum, line) => sum + 8 + line.length * 12, 0);

  recent.set(etag, { runs, bytes });
  recentBytes += bytes;

  for (const [old, entry] of recent) {
    if (recentBytes <= RECENT_BYTES) break;

    recent.delete(old);
    recentBytes -= entry.bytes;
  }
};

// About how much Shiki colors between pauses, a few milliseconds' work, so a large file never
// holds up other requests and streams for long. Each slice is whole lines, and carries on from the
// grammar's state at the end of the one before, so a string or comment across them stays one.
const SLICE = 8_000;

const slices = (text: string) => {
  const lines = text.split('\n');
  const found: string[] = [];
  let start = 0;
  let size = 0;

  for (const [at, line] of lines.entries()) {
    size += line.length + 1;

    if (size >= SLICE || at === lines.length - 1) {
      found.push(lines.slice(start, at + 1).join('\n'));
      start = at + 1;
      size = 0;
    }
  }

  return found;
};

const tokenize = async ({
  text,
  language,
  theme,
}: Omit<Target, 'etag'>): Promise<HighlightRuns> => {
  const colors: string[] = [];
  const index = new Map<string, number>();
  const lines: HighlightRuns['lines'] = [];
  let background = '';
  let grammarState: Awaited<ReturnType<typeof codeToTokens>>['grammarState'];

  // Each run as its length and its color's place in the palette, the foreground first.
  const colorOf = (color = colors[0] ?? '') => {
    const key = color.toLowerCase();
    const found = index.get(key);

    if (found !== undefined) return found;

    index.set(key, colors.length);
    colors.push(color);

    return colors.length - 1;
  };

  for (const slice of slices(text)) {
    const result = await codeToTokens(slice, {
      lang: language,
      theme,
      ...(grammarState ? { grammarState } : {}),
    });

    if (!colors.length) colorOf(result.fg ?? '');

    background = result.bg ?? '';
    grammarState = result.grammarState;

    for (const line of result.tokens)
      lines.push(
        line.map(({ content, color, fontStyle }): [number, number] | [number, number, number] =>
          fontStyle && fontStyle > 0
            ? [content.length, colorOf(color), fontStyle]
            : [content.length, colorOf(color)],
        ),
      );

    await Bun.sleep(0);
  }

  return { background, colors, lines };
};

/** Code colored by the same Shiki grammars and themes as the web's code view, as compact runs. */
export const highlightCode = async (target: Target): Promise<CodeHighlight> => {
  const known = recent.get(target.etag);

  if (known) {
    recent.delete(target.etag);
    recent.set(target.etag, known);

    return { language: target.language, theme: target.theme, ...known.runs };
  }

  const runs = await tokenize({
    text: target.text,
    language: target.language,
    theme: target.theme,
  });

  remember(target.etag, runs);

  return { language: target.language, theme: target.theme, ...runs };
};

// Measured on this repository's code, Shiki colors about 700 characters a millisecond once its
// languages are loaded, so a file this long, longer than all but a handful of source files, takes
// under 100 ms. Loading a language takes a few hundred the first time, and the file doesn't wait for
// that: it opens without colors, and they're kept for the next read.
const QUICK_LENGTH = 60_000;
const QUICK_WAIT_MS = 100;

/**
 * The file with its colors in `theme` when they're quick to work out, so it opens already colored.
 * Without them the client colors it itself.
 */
export const withQuickColors = async (
  file: CodeFile,
  theme: SyntaxTheme | undefined,
  waitMs = QUICK_WAIT_MS,
): Promise<CodeFile> => {
  if (!theme || !('text' in file) || file.large || file.text.length > QUICK_LENGTH) return file;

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

  if (c.req.header('If-None-Match') === target.etag) return c.body(null, 304);

  return c.json(await highlightCode(target));
};

// The text, its characters each escaped as JSON may, and room for the rest of the body.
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
