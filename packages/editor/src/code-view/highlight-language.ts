import { getFiletypeFromFileName } from '@pierre/diffs';
import type { FileDiffMetadata, SupportedLanguages } from '@pierre/diffs';

// oxlint-disable-next-line visor/comments -- @pierre/diffs names file types @pierre/highlights can't color
/** File types `@pierre/diffs` knows by name that `@pierre/highlights` has no grammar for. */
export const UNCOLORED_LANGUAGES: ReadonlySet<string> = new Set([
  'soy',
  'jison',
  'jssm',
  'logo',
  'narrat',
  'polar',
  'rel',
  'tasl',
  '文言',
]);

export const highlightLanguage = (path: string): SupportedLanguages => {
  const language = getFiletypeFromFileName(path);

  return UNCOLORED_LANGUAGES.has(language) ? 'text' : language;
};

export const withHighlightLanguage = (file: FileDiffMetadata): FileDiffMetadata => ({
  ...file,
  lang: highlightLanguage(file.name),
});
