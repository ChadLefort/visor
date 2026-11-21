import { type FileDiffMetadata, getFiletypeFromFileName } from '@pierre/diffs';

import { bundledLanguages } from './languages';

export const isBundledLanguage = (language: string): language is keyof typeof bundledLanguages =>
  Object.hasOwn(bundledLanguages, language);

/** The bundled language a file's name or a named language asks for, or plain text. */
export const highlightLanguage = (name: string, named?: string) => {
  const language = named ?? getFiletypeFromFileName(name);

  return isBundledLanguage(language) ? language : 'text';
};

export const getHighlightLanguage = (file: FileDiffMetadata) =>
  highlightLanguage(file.name, file.lang);

export const withHighlightLanguage = (file: FileDiffMetadata): FileDiffMetadata => ({
  ...file,
  lang: getHighlightLanguage(file),
});
