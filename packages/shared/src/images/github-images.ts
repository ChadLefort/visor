const ATTACHMENT =
  /^\/(?:user-attachments\/assets|[\w.-]+\/[\w.-]+\/assets\/\d+)\/[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

const UPLOADED_IMAGE = /^\/\d+\/[\w.-]+\.(?:png|jpe?g|gif|webp)$/i;
const CAMO_IMAGE = /^\/[\da-f]{40,64}\/[\da-f]+$/i;

/** The longest picture address taken, in UTF-16 units. */
export const MAX_GITHUB_IMAGE_URL = 8192;

/** The paths GitHub serves pictures at, by host. */
export const GITHUB_IMAGE_PATHS = new Map([
  ['github.com', ATTACHMENT],
  ['user-images.githubusercontent.com', UPLOADED_IMAGE],
  ['private-user-images.githubusercontent.com', UPLOADED_IMAGE],
  ['camo.githubusercontent.com', CAMO_IMAGE],
]);

/** Only GitHub's attachment and image-proxy addresses, never repository pages or arbitrary hosts. */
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
