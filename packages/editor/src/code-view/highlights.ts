import {
  codeToTokens,
  isSupportedLanguage,
  LiveTokenizer,
  StreamTokenizer,
} from '@pierre/highlights';
import type { Lang, Theme, ThemedToken } from '@pierre/highlights';
import type { SyntaxTheme } from '@visor/shared/appearance/themes';
import type { CodeRun } from '@visor/shared/code/highlight';

import { readableCodeTheme } from './readable-code';

const MAX_TOKENIZE_LINE_LENGTH = 2000;

const THEME_LOADERS = {
  'dark-plus': () => import('@pierre/highlights/themes/dark-plus'),
  'one-dark-pro': () => import('@pierre/highlights/themes/one-dark-pro'),
  dracula: () => import('@pierre/highlights/themes/dracula'),
  'catppuccin-mocha': () => import('@pierre/highlights/themes/catppuccin-mocha'),
  'tokyo-night': () => import('@pierre/highlights/themes/tokyo-night'),
  'gruvbox-dark-medium': () => import('@pierre/highlights/themes/gruvbox-dark-medium'),
  nord: () => import('@pierre/highlights/themes/nord'),
  'rose-pine': () => import('@pierre/highlights/themes/rose-pine'),
  'github-dark': () => import('@pierre/highlights/themes/github-dark'),
  'catppuccin-latte': () => import('@pierre/highlights/themes/catppuccin-latte'),
  'github-light': () => import('@pierre/highlights/themes/github-light'),
  'solarized-light': () => import('@pierre/highlights/themes/solarized-light'),
  'one-light': () => import('@pierre/highlights/themes/one-light'),
} satisfies Record<SyntaxTheme, () => Promise<{ default: Theme }>>;

type ThemeEntry = { theme: Theme; foreground: string; background: string };

const loadedThemes = new Map<SyntaxTheme, ThemeEntry>();
const loadingThemes = new Map<SyntaxTheme, Promise<ThemeEntry>>();

const loadEntry = async (theme: SyntaxTheme) => {
  const cached = loadedThemes.get(theme);

  if (cached) {
    return cached;
  }

  let loading = loadingThemes.get(theme);

  if (!loading) {
    loading = THEME_LOADERS[theme]()
      .then((module) => {
        const loaded = readableCodeTheme(theme, module.default);
        const { fg = '', bg = '' } = codeToTokens('', { lang: 'text', theme: loaded });
        const entry: ThemeEntry = { theme: loaded, foreground: fg, background: bg };

        loadedThemes.set(theme, entry);
        loadingThemes.delete(theme);

        return entry;
      })
      .catch((error: unknown) => {
        loadingThemes.delete(theme);

        throw error;
      });
    loadingThemes.set(theme, loading);
  }

  return await loading;
};

export const loadHighlightTheme = async (theme: SyntaxTheme): Promise<Theme> =>
  (await loadEntry(theme)).theme;

export const scopeColor = async (theme: SyntaxTheme, scope: string) => {
  const { theme: loaded, foreground } = await loadEntry(theme);
  const parts = scope.split('.');

  const found = parts
    .map((_, dropped) => loaded.style.syntax?.[parts.slice(0, parts.length - dropped).join('.')])
    .map((style) => (typeof style === 'string' ? style : style?.color))
    .find(Boolean);

  return (found ?? foreground).slice(0, 7).toLowerCase();
};

const resolveHighlightLang = (language: string): Lang => {
  const normalized = language.toLowerCase();

  return isSupportedLanguage(normalized) ? normalized : 'text';
};

type HighlightOptions = {
  lang: string;
  theme: SyntaxTheme;
};

export const highlightTokens = async (code: string, { lang, theme }: HighlightOptions) => {
  const { theme: loaded } = await loadEntry(theme);

  return codeToTokens(code, {
    lang: resolveHighlightLang(lang),
    theme: loaded,
    tokenizeMaxLineLength: MAX_TOKENIZE_LINE_LENGTH,
  });
};

const HTML_ESCAPE: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const escapeHtml = (value: string) =>
  value.replaceAll(/[&<>"']/g, (character) => HTML_ESCAPE[character] ?? character);

const tokenStyle = (token: ThemedToken, foreground: string) => {
  const parts: string[] = [];

  if (token.color && token.color.toLowerCase() !== foreground) {
    parts.push(`color:${token.color}`);
  }

  if (token.bgColor) {
    parts.push(`background-color:${token.bgColor}`);
  }

  const style = token.fontStyle ?? 0;

  if (style & 1) {
    parts.push('font-style:italic');
  }

  if (style & 2) {
    parts.push('font-weight:bold');
  }

  if (style & 4) {
    parts.push('text-decoration:underline');
  }

  return parts.join(';');
};

const renderLine = (tokens: readonly ThemedToken[], foreground: string) =>
  tokens
    .map((token) => {
      const escaped = escapeHtml(token.content);
      const style = tokenStyle(token, foreground);

      return style ? `<span style="${style}">${escaped}</span>` : escaped;
    })
    .join('');

export const highlightHtml = async (code: string, options: HighlightOptions) => {
  const { tokens, fg = '', bg = '' } = await highlightTokens(code, options);
  const foreground = fg.toLowerCase();

  const rootStyle = [bg ? `background-color:${bg}` : '', fg ? `color:${fg}` : '']
    .filter(Boolean)
    .join(';');

  const lines = tokens
    .map((line) => `<span class="line">${renderLine(line, foreground)}</span>`)
    .join('\n');

  return `<pre class="highlights"${rootStyle ? ` style="${rootStyle}"` : ''}><code>${lines}</code></pre>`;
};

type TokenRun = Pick<ThemedToken, 'content' | 'color' | 'bgColor' | 'fontStyle'>;

// oxlint-disable-next-line visor/comments -- sliced packing needs color indexes shared across calls
// One color table across every call, so lines packed a slice at a time share their indexes.
export const tokenPacker = (foreground: string) => {
  const colors = [foreground];
  const index = new Map([[foreground.toLowerCase(), 0]]);

  const colorOf = (color?: string) => {
    if (!color) return 0;

    const key = color.toLowerCase();
    const found = index.get(key);

    if (found !== undefined) return found;

    index.set(key, colors.length);
    colors.push(color);

    return colors.length - 1;
  };

  const packRun = ({ content, color, bgColor, fontStyle = 0 }: TokenRun): CodeRun => {
    if (bgColor) return [content.length, colorOf(color), fontStyle, colorOf(bgColor)];

    return fontStyle > 0
      ? [content.length, colorOf(color), fontStyle]
      : [content.length, colorOf(color)];
  };

  const packTokenLines = (tokenLines: readonly (readonly TokenRun[])[]) =>
    tokenLines.map((line) => line.map(packRun));

  return { colors, packTokenLines };
};

export const createLiveTokenizer = async (
  code: string,
  { lang, theme, renderRange }: HighlightOptions & { renderRange: readonly [number, number] },
) => {
  const { theme: loaded, foreground } = await loadEntry(theme);

  const tokenizer = new LiveTokenizer({
    code,
    lang: resolveHighlightLang(lang),
    theme: loaded,
    tokenizeMaxLineLength: MAX_TOKENIZE_LINE_LENGTH,
    renderRange,
  });

  return { tokenizer, foreground };
};

export const createStreamTokenizer = async ({ lang, theme }: HighlightOptions) => {
  const { theme: loaded, foreground, background } = await loadEntry(theme);

  const tokenizer = new StreamTokenizer({
    lang: resolveHighlightLang(lang),
    theme: loaded,
    tokenizeMaxLineLength: MAX_TOKENIZE_LINE_LENGTH,
  });

  return { tokenizer, foreground, background };
};
