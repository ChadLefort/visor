import { realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

import { assetResponse } from '@/lib/compression.server';
import { securityHeaders } from '@/lib/http/response.server';

// The file's real path, when it stays inside the client build after any symlinks resolve.
const containedAsset = async (clientRoot: string, target: string) => {
  if (!target.startsWith(`${clientRoot}${sep}`)) return undefined;

  try {
    const [root, real] = await Promise.all([realpath(clientRoot), realpath(target)]);

    return real.startsWith(`${root}${sep}`) ? real : undefined;
  } catch {
    // An unresolved asset cannot pass the real-path containment check.

    return undefined;
  }
};

/** A built file under `/assets/` from `clientRoot`, or undefined when the request isn't for one. */
export const clientAssetResponse = async (request: Request, clientRoot: string) => {
  const path = new URL(request.url).pathname;

  if ((request.method !== 'GET' && request.method !== 'HEAD') || !path.startsWith('/assets/')) {
    return undefined;
  }

  let decoded: string;

  try {
    decoded = decodeURIComponent(path);
  } catch {
    return new Response('Bad asset path.', { status: 400, headers: securityHeaders() });
  }

  const target = await containedAsset(clientRoot, resolve(clientRoot, `.${decoded}`));

  if (target) {
    const file = Bun.file(target);

    if (await file.exists()) return assetResponse(request, file, securityHeaders());
  }

  return new Response('Not found.', { status: 404, headers: securityHeaders() });
};
