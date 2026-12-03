import { getFiletypeFromFileName } from '@pierre/diffs';
import type { FileDiffMetadata } from '@pierre/diffs';
import type { Lang } from '@pierre/highlights';

import { HIGHLIGHT_LANGUAGES } from './languages';

export const isBundledLanguage = (language: string): language is Lang =>
  HIGHLIGHT_LANGUAGES.has(language.toLowerCase());

export const highlightLanguage = (name: string, named?: string): Lang => {
  const language = (named ?? getFiletypeFromFileName(name)).toLowerCase();

  return isBundledLanguage(language) ? language : 'text';
};

export const getHighlightLanguage = (file: FileDiffMetadata) =>
  highlightLanguage(file.name, file.lang);

export const withHighlightLanguage = (file: FileDiffMetadata): FileDiffMetadata => ({
  ...file,
  lang: getHighlightLanguage(file),
});
