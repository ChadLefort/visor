import { realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

import { FRAME_PAGE_PATH } from '@visor/shared/frame';

import { assetResponse } from '@/lib/compression.server';
import { securityHeaders } from '@/lib/http/response.server';

const FRAME_CAMERA_PAGE = 'camera/';

const text = (status: number, body: string) =>
  new Response(body, {
    status,
    headers: {
      ...securityHeaders(),
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });

// The file's real path, when it stays inside the frame's build after any symlinks resolve.
const contained = async (root: string, target: string) => {
  try {
    const [base, real] = await Promise.all([realpath(root), realpath(target)]);

    return real.startsWith(`${base}${sep}`) ? real : undefined;
  } catch {
    // A missing file or build isn't served.
    return undefined;
  }
};

/** Whether a path is the frame's page or one of its files. */
export const isFramePagePath = (path: string) =>
  path === FRAME_PAGE_PATH.slice(0, -1) || path.startsWith(FRAME_PAGE_PATH);

/**
 * The frame's built page from `root` (apps/frame/dist): `index.html` revalidated on every load, so
 * a new build reaches the frame at its next reload, and its content-hashed files cached for good.
 * Answers undefined for any other path.
 */
export const framePageResponse = async (request: Request, root: string) => {
  const path = new URL(request.url).pathname;

  if (!isFramePagePath(path)) return undefined;

  if (request.method !== 'GET' && request.method !== 'HEAD')
    return text(405, 'Method not allowed.');

  if (path === FRAME_PAGE_PATH.slice(0, -1))
    return new Response(null, {
      status: 308,
      headers: { ...securityHeaders(), Location: FRAME_PAGE_PATH },
    });

  let relative: string;

  try {
    relative = decodeURIComponent(path.slice(FRAME_PAGE_PATH.length)) || 'index.html';
  } catch {
    return text(400, 'Bad frame path.');
  }

  // A camera's view is the same page, which reads the camera from its path.
  if (relative.startsWith(FRAME_CAMERA_PAGE)) relative = 'index.html';

  const target = resolve(root, relative);
  const file = target.startsWith(`${resolve(root)}${sep}`) && (await contained(root, target));

  if (!file || !(await Bun.file(file).exists()))
    return text(
      404,
      relative === 'index.html'
        ? 'The frame page is not built. Run `bun run build` in apps/frame.'
        : 'Not found.',
    );

  const body = Bun.file(file);

  if (relative !== 'index.html') return assetResponse(request, body, securityHeaders());

  return new Response(request.method === 'HEAD' ? null : body, {
    headers: {
      ...securityHeaders(),
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
    },
  });
};
