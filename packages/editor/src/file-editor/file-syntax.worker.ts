import { ownKey } from '@visor/shared/object-keys';

import {
  bundledLanguages,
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
  const lang = ownKey(bundledLanguages, language) ?? 'text';

  await shiki.loadTheme(theme);

  if (lang !== 'text') await shiki.loadLanguage(lang);

  const { tokens, fg } = shiki.codeToTokens(code, { lang, theme });

  return {
    id,
    foreground: fg ?? '',
    lines: tokens.map((line) => line.map((token) => [token.content.length, token.color ?? ''])),
  };
};

self.onmessage = (event: MessageEvent<SyntaxRequest>) => {
  void tokenize(event.data)
    .catch(() => ({ id: event.data.id, foreground: '', lines: [] }))
    .then((result) => self.postMessage(result));
};
