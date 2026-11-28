// The app's pages only load images from the backend, so it fetches the few outside ones it shows,
// like the desktop browser's tab icons and GitHub avatars, and serves them itself.

import { readBounded } from '@visor/shared/bounded-body';

import { isPrivateHost, reachedHosts, resolveHost } from '~/server/browser/local-address';

const MAX_BYTES = 262_144;
const FETCH_MS = 3000;
const REDIRECTS = [301, 302, 303, 307, 308];
const MAX_REDIRECTS = 3;

export type RemoteImage = { bytes: ArrayBuffer; type: string };

/** Reads an image without buffering more than the caller allows. */
export const readImageResponse = async (
  response: Response | undefined,
  maxBytes = MAX_BYTES,
): Promise<RemoteImage | undefined> => {
  const type = response?.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
  const length = Number(response?.headers.get('content-length') ?? 0);

  if (!response?.ok || !response.body || !type.startsWith('image/') || length > maxBytes) {
    await response?.body?.cancel().catch(() => {
      // A refused image has no body to consume, and cancellation may race closure.
    });

    return undefined;
  }

  // Stops reading as soon as the image is too big, so a huge answer never sits in memory.
  const bytes = await readBounded(response.body, { limit: maxBytes }).catch(
    () => /* A failed or oversized image read leaves the optional image unavailable. */ undefined,
  );

  return bytes && { bytes: bytes.buffer, type };
};

export const remoteImageResponse = (image: RemoteImage | undefined) =>
  image
    ? new Response(image.bytes, {
        headers: {
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
          'Content-Type': image.type,
          'Cache-Control': 'private, max-age=86400',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    : new Response(null, { status: 404 });

/** The image at an address, when it answers quickly with a reasonably small one. */
export const fetchImage = async (
  url: string,
  signal: AbortSignal,
): Promise<RemoteImage | undefined> => {
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(FETCH_MS)]),
    headers: { accept: 'image/*' },
  }).catch(
    () => /* An unreachable image is omitted rather than breaking its containing view. */ undefined,
  );

  return readImageResponse(response);
};

/** Follows redirects itself, so `vet` sees every address before it's asked; a refused one ends it. */
export const fetchVetted = async (
  url: string,
  vet: (url: string) => Promise<string | undefined> | string | undefined,
  send: (url: string) => Promise<Response | undefined>,
) => {
  let next = await vet(url);

  for (let redirects = 0; next && redirects <= MAX_REDIRECTS; redirects++) {
    const response = await send(next);

    if (!response || !REDIRECTS.includes(response.status)) return response;

    const location = response.headers.get('location');

    await response.body?.cancel().catch(() => {
      // A redirect body is unused and may already be closed.
    });
    next =
      location && URL.canParse(location, next)
        ? await vet(new URL(location, next).href)
        : undefined;
  }

  return undefined;
};

/**
 * A page's icon, which the page names itself: from the page's own origin, or else only from a
 * public address, so a page can't point the backend at this computer or the LAN.
 */
export const fetchPageIcon = async (
  icon: string,
  page: string,
  signal: AbortSignal,
  resolve = resolveHost,
): Promise<RemoteImage | undefined> => {
  const own = URL.parse(page)?.origin;
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(FETCH_MS)]);

  const vet = async (url: string) => {
    const target = URL.parse(url);

    if (!target || !['http:', 'https:'].includes(target.protocol)) return undefined;

    if (target.origin === own) return url;

    return (await reachedHosts(target.hostname, resolve)).some(isPrivateHost) ? undefined : url;
  };

  const response = await fetchVetted(icon, vet, (url) =>
    fetch(url, { signal: timeout, redirect: 'manual', headers: { accept: 'image/*' } }).catch(
      () =>
        /* An unreachable icon is omitted rather than breaking its containing view. */ undefined,
    ),
  );

  return readImageResponse(response);
};
