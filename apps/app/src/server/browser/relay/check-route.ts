import { PANE_CHECK_PATH, paneCheckPathNonce } from '@visor/shared/browser/browser-pane-check';
import { Hono } from 'hono';

/**
 * Where the backend sends a pane to tell which view it is. It answers every well-formed nonce the
 * same, with no session, since the desktop host hears the navigation before any request is sent.
 * Any other answer would be a page that commits over the pane's start page.
 */
export const createPaneCheckRoutes = () =>
  new Hono().all(`${PANE_CHECK_PATH}/*`, (c) => {
    if (c.req.method !== 'GET' || !paneCheckPathNonce(c.req.path)) {
      return c.body(null, 404, { 'Cache-Control': 'no-store' });
    }

    return c.body(null, 204, { 'Cache-Control': 'no-store' });
  });
