import { getFiletypeFromFileName } from '@pierre/diffs';
import type { FileDiffMetadata } from '@pierre/diffs';
import type { Lang } from '@pierre/highlights';

import { HIGHLIGHT_LANGUAGES } from './languages';

const isBundledLanguage = (language: string): language is Lang =>
  HIGHLIGHT_LANGUAGES.has(language.toLowerCase());

export const highlightLanguage = (name: string, named?: string): Lang => {
  const language = (named ?? getFiletypeFromFileName(name)).toLowerCase();

  if (named !== undefined && language === 'ansi') return 'ansi';

  return isBundledLanguage(language) ? language : 'text';
};

export const withHighlightLanguage = (file: FileDiffMetadata): FileDiffMetadata => ({
  ...file,
  lang: highlightLanguage(file.name, file.lang),
});
