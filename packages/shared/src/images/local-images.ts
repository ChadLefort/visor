import { objectKeys } from '../object-keys';

const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

export const RASTER_IMAGE_TYPES = [...new Set(Object.values(IMAGE_TYPES))];

export const MEDIA_EXTENSIONS = {
  image: Object.keys(IMAGE_TYPES),
  video: ['mov', 'mp4', 'm4v', 'webm'],
  audio: ['mp3', 'm4a', 'aac', 'wav', 'ogg', 'opus', 'flac'],
};

export type MediaKind = keyof typeof MEDIA_EXTENSIONS | 'document';

export const mediaKind = (name: string): MediaKind => {
  const extension = name.split('.').at(-1)?.toLowerCase() ?? '';

  const kind = objectKeys(MEDIA_EXTENSIONS).find((key) =>
    MEDIA_EXTENSIONS[key].includes(extension),
  );

  return kind ?? 'document';
};

export const imageType = (path: string) => IMAGE_TYPES[path.split('.').at(-1)?.toLowerCase() ?? ''];

export const codeImageType = (path: string) =>
  path.toLowerCase().endsWith('.svg') ? 'image/svg+xml' : imageType(path);

export const LOCAL_IMAGE_ROUTE = '/local-image';

export const LOCAL_IMAGE_PATH = `/api${LOCAL_IMAGE_ROUTE}`;

export const localImageSrc = (path: string) =>
  `${LOCAL_IMAGE_PATH}?path=${encodeURIComponent(path)}`;

export const localImagePath = (src: string) => {
  const path = src.replace(/^file:\/\//, '');

  if (!path.startsWith('/') || path.startsWith('//') || !imageType(path)) return undefined;

  try {
    return decodeURI(path);
  } catch {
    return path;
  }
};
