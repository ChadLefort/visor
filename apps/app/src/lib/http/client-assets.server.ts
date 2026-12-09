import { realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

import { assetResponse } from '~/lib/compression.server';
import { securityHeaders } from '~/lib/http/response.server';

export const containedFile = async (root: string, target: string) => {
  if (!target.startsWith(`${resolve(root)}${sep}`)) return undefined;

  try {
    const [base, real] = await Promise.all([realpath(root), realpath(target)]);

    return real.startsWith(`${base}${sep}`) ? real : undefined;
  } catch {
    return undefined;
  }
};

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

  const target = await containedFile(clientRoot, resolve(clientRoot, `.${decoded}`));

  if (target) {
    const file = Bun.file(target);

    if (await file.exists()) return assetResponse(request, file, securityHeaders());
  }

  return new Response('Not found.', { status: 404, headers: securityHeaders() });
};
