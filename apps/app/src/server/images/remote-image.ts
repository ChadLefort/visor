// The app's pages only load images from the backend, so it fetches the few outside ones it shows,
// like the desktop browser's tab icons and GitHub avatars, and serves them itself.

import { readBounded } from '@visor/shared/bounded-body';

const MAX_BYTES = 262_144;
const FETCH_MS = 3000;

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

/** An outside image as the app serves it, or a 404 without one. */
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
