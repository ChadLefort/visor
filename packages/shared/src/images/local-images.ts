const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

export const RASTER_IMAGE_TYPES = [...new Set(Object.values(IMAGE_TYPES))];

/**
 * The file names each of the app's own viewers takes: a picture shows inline, video and audio play
 * in the player, and anything else opens as a document.
 */
export const MEDIA_EXTENSIONS = {
  image: Object.keys(IMAGE_TYPES),
  video: ['mov', 'mp4', 'm4v', 'webm'],
  audio: ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'opus', 'flac'],
};

export type MediaKind = keyof typeof MEDIA_EXTENSIONS | 'document';

export const mediaKind = (name: string): MediaKind => {
  const extension = name.split('.').at(-1)?.toLowerCase() ?? '';

  const kind = (Object.keys(MEDIA_EXTENSIONS) as (keyof typeof MEDIA_EXTENSIONS)[]).find((key) =>
    MEDIA_EXTENSIONS[key].includes(extension),
  );

  return kind ?? 'document';
};

/** A picture's type from its file name, or nothing for files that aren't pictures. */
export const imageType = (path: string) => IMAGE_TYPES[path.split('.').at(-1)?.toLowerCase() ?? ''];

/** A picture the Code view shows. An svg is one too, which only ever loads through an image tag. */
export const codeImageType = (path: string) =>
  path.toLowerCase().endsWith('.svg') ? 'image/svg+xml' : imageType(path);

/** The file a Markdown image points at when it's a picture on this machine, like a reply's photo. */
export const localImagePath = (src: string) => {
  const path = src.replace(/^file:\/\//, '');

  if (!path.startsWith('/') || path.startsWith('//') || !imageType(path)) return undefined;

  try {
    return decodeURI(path);
  } catch {
    return path;
  }
};
