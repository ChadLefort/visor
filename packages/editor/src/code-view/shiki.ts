import { SHIKI_THEMES } from '@visor/ui/themes/shiki-themes';
import { createBundledHighlighter, createSingletonShorthands } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';

import { bundledLanguages } from './languages';

export { createCssVariablesTheme, getTokenStyleObject, stringifyTokenStyle } from 'shiki/core';
export { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
export { createOnigurumaEngine } from 'shiki/engine/oniguruma';
// The diff renderer reads the language table from `shiki/langs`, which resolves here.
export { bundledLanguages } from './languages';

export const createHighlighter = createBundledHighlighter({
  langs: bundledLanguages,
  themes: SHIKI_THEMES,
  engine: () => createJavaScriptRegexEngine(),
});

export const { codeToHtml, codeToTokens } = createSingletonShorthands(createHighlighter);
