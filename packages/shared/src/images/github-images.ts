const ATTACHMENT =
  /^\/(?:user-attachments\/assets|[\w.-]+\/[\w.-]+\/assets\/\d+)\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

const UPLOADED_IMAGE = /^\/\d+\/[\w.-]+\.(?:png|jpe?g|gif|webp)$/i;
const CAMO_IMAGE = /^\/[\da-f]{40,64}\/[\da-f]+$/i;

/** In UTF-16 units. */
export const MAX_GITHUB_IMAGE_URL = 8192;

export const GITHUB_IMAGE_PATHS = new Map([
  ['github.com', ATTACHMENT],
  ['user-images.githubusercontent.com', UPLOADED_IMAGE],
  ['private-user-images.githubusercontent.com', UPLOADED_IMAGE],
  ['camo.githubusercontent.com', CAMO_IMAGE],
]);

const pullImagePath = (repository: string, number: string) =>
  `/api/github/pulls/${repository}/${number}/image`;

// oxlint-disable-next-line visor/comments -- the iPhone app fills these placeholders
/** With `:repository` and `:number` for the iPhone app to fill in. */
export const GITHUB_IMAGE_PATH = pullImagePath(':repository', ':number');

export const githubImageSrc = (pull: { repository: string; number: number }, source: string) =>
  `${pullImagePath(pull.repository, String(pull.number))}?source=${encodeURIComponent(source)}`;

export const githubImageUrl = (src: string) => {
  if (src.length > MAX_GITHUB_IMAGE_URL || /[\s\\]/.test(src) || !URL.canParse(src)) {
    return undefined;
  }

  const url = new URL(src);

  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    return undefined;
  }

  if (!GITHUB_IMAGE_PATHS.get(url.hostname)?.test(url.pathname)) {
    return undefined;
  }

  url.hash = '';

  return url.href;
};
