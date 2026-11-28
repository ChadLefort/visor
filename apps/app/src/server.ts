import { randomBytes } from 'node:crypto';

import handler, { createServerEntry } from '@tanstack/react-start/server-entry';
import { isApiPath } from '@visor/shared/web-shell';

import { compressResponse } from '@/lib/compression.server';
import { pageHeaders } from '@/lib/http/response.server';
import { withNonce } from '@/lib/nonce.server';
import { getRuntime, getRuntimeConfig } from '@/lib/runtime.server';
import { rejectUntrustedRequest } from '@/server/auth/request-policy';
import { framePageResponse } from '@/server/frame/page';
import { FRAME_PAGE_ROOT } from '@/server/frame/page-root';
import { pwaResponse } from '@/web/pwa/routes.server';

export { rejectUntrustedRequest } from '@/server/auth/request-policy';
export { isApiPath } from '@visor/shared/web-shell';
export { clientAssetResponse } from '@/lib/http/client-assets.server';
export { framePageResponse } from '@/server/frame/page';
export { securityHeaders } from '@/lib/http/response.server';
export { prepareDesktopProfile } from '@/desktop/profile';

export {
  closeRuntime,
  enableRuntimeRestart,
  bindRuntimeListener,
  getRuntime as startRuntime,
  getRuntimeConfig,
  onRuntimeClose,
  openRuntimeBrowserAfterListen,
  runtimeEnded,
} from '@/lib/runtime.server';

// On a phone, the installed app shows the other instances inside it, so pages let them frame this one.
const framingInstances = async (headers: Headers) => {
  if (!headers.get('Content-Type')?.startsWith('text/html')) return [];

  const { settings } = await (await getRuntime()).profile.settings.read();

  return settings.instances?.map((instance) => instance.url) ?? [];
};

type EntryOptions = Parameters<typeof handler.fetch>[1];

// The built server names the client itself. Vite's dev server passes none, but the request it
// hands over is srvx's, which carries the socket's address.
const clientAddress = (request: Request, options: EntryOptions) =>
  options?.context?.clientAddress ??
  ('ip' in request && typeof request.ip === 'string' ? request.ip : undefined);

const respond = async (request: Request, options: EntryOptions) => {
  const config = getRuntimeConfig();

  // The API checks its own Host, keys and Origin; only pages go through the checks below.
  if (isApiPath(new URL(request.url).pathname))
    return (await getRuntime()).api.fetch(request, clientAddress(request, options));

  const rejected = rejectUntrustedRequest(request, config);

  if (rejected) return rejected;

  // Built servers serve the frame's page from beside the app; development serves its checkout's build.
  if (import.meta.env.DEV) {
    const page = await framePageResponse(request, FRAME_PAGE_ROOT);

    if (page) return page;
  }

  const pwa = pwaResponse(request, config.origin);

  if (pwa) {
    return pwa;
  }

  const nonce = randomBytes(18).toString('base64');

  const response = await withNonce(nonce, () =>
    handler.fetch(request, { ...options, context: { ...options?.context, nonce } }),
  );

  const headers = pageHeaders(
    response.headers,
    nonce,
    await framingInstances(response.headers),
    (await getRuntime()).app.errorReports.origin,
  );

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};

export default createServerEntry({
  fetch: async (request, options) => compressResponse(request, await respond(request, options)),
});
