import { githubImageUrl } from '@visor/shared/images/github-images';
import { RASTER_IMAGE_TYPES } from '@visor/shared/images/local-images';

import { readImageResponse, type RemoteImage } from '@/server/images/remote-image';

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_REDIRECTS = 3;

type ImageFetch = (url: string, options: RequestInit) => Promise<Response>;

const attachmentResponse = async (source: string, signal: AbortSignal, run: ImageFetch) => {
  let url = githubImageUrl(source);
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);

  for (let redirects = 0; url && redirects <= MAX_REDIRECTS; redirects++) {
    const response = await run(url, {
      signal: timeout,
      redirect: 'manual',
      credentials: 'omit',
      headers: { accept: RASTER_IMAGE_TYPES.join(', ') },
    }).catch(() => /* An unavailable attachment is represented as a missing image. */ undefined);

    if (!response || ![301, 302, 303, 307, 308].includes(response.status)) return response;

    const location = response.headers.get('location');

    await response.body?.cancel().catch(() => {
      // A redirect body is unused and may already be closed.
    });
    url =
      location && URL.canParse(location, url)
        ? githubImageUrl(new URL(location, url).href)
        : undefined;
  }

  return undefined;
};

/** Public or API-signed attachments; no credentials go to image hosts or redirect targets. */
export const fetchGithubImage = async (
  source: string,
  signal: AbortSignal,
  run: ImageFetch = fetch,
  refresh?: () => Promise<string | undefined>,
): Promise<RemoteImage | undefined> => {
  const response = await attachmentResponse(source, signal, run);

  if (!response) return undefined;

  if (refresh && [401, 403, 404].includes(response.status) && !signal.aborted) {
    await response.body?.cancel().catch(() => {
      // The rejected response body is unused before refreshing the signed URL.
    });

    const renewed = await refresh();

    return renewed ? fetchGithubImage(renewed, signal, run) : undefined;
  }

  const type = response.headers.get('content-type')?.split(';')[0]?.trim() ?? '';

  if (!RASTER_IMAGE_TYPES.some((allowed) => allowed === type)) {
    await response.body?.cancel().catch(() => {
      // The refused image body is unused and may already be closed.
    });

    return undefined;
  }

  return readImageResponse(response, MAX_BYTES);
};
