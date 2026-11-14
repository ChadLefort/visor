import { type FileDiffMetadata, getFiletypeFromFileName } from '@pierre/diffs';

import { bundledLanguages } from './languages';

export const isBundledLanguage = (language: string): language is keyof typeof bundledLanguages =>
  Object.hasOwn(bundledLanguages, language);

export const getHighlightLanguage = (file: FileDiffMetadata) => {
  const language = file.lang ?? getFiletypeFromFileName(file.name);

  return isBundledLanguage(language) ? language : 'text';
};

export const withHighlightLanguage = (file: FileDiffMetadata): FileDiffMetadata => ({
  ...file,
  lang: getHighlightLanguage(file),
});
