import {
  type bundledLanguages,
  createHighlighter,
  createJavaScriptRegexEngine,
} from '../code-view/shiki';
import type { SyntaxRequest, SyntaxResult } from './file-syntax';

let highlighter: ReturnType<typeof createHighlighter> | undefined;

const shared = () =>
  (highlighter ??= createHighlighter({
    themes: [],
    langs: [],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  }));

const tokenize = async ({ id, code, language, theme }: SyntaxRequest): Promise<SyntaxResult> => {
  const shiki = await shared();
  const lang = language as keyof typeof bundledLanguages;

  await shiki.loadTheme(theme);

  if (language !== 'text') await shiki.loadLanguage(lang);

  const { tokens, fg } = shiki.codeToTokens(code, { lang, theme });

  return {
    id,
    foreground: fg ?? '',
    lines: tokens.map((line) => line.map((token) => [token.content.length, token.color ?? ''])),
  };
};

self.onmessage = (event: MessageEvent<SyntaxRequest>) => {
  void tokenize(event.data)
    // A grammar that can't load leaves the file readable, in the editor's plain text color.
    .catch(() => ({ id: event.data.id, foreground: '', lines: [] }))
    .then((result) => self.postMessage(result));
};
