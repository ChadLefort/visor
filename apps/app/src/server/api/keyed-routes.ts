import { EXTENSION_LINK_PATH } from '@visor/shared/browser/browser-extension';
import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import type { StreamHooks } from '~/lib/http/response.server';
import { createExtensionLinkedRoutes } from '~/server/browser-extension/linked-route';
import { createPaneLinkedRoutes } from '~/server/browser/relay/host-route';
import { PANE_LINK_PATH } from '~/server/browser/relay/pane-relay';
import { createVoiceRoutes } from '~/server/home-assistant/route';
import { createHomepageStatusRoutes } from '~/server/homepage/route';
import { createLinkedServerRoutes } from '~/server/link/keyed-route';
import { createPushRelayRoutes } from '~/server/push/route';
import type { Application } from '~/server/runtime/application.ts';

/**
 * Servers bring a key or a signature, not a session cookie, and send no Origin, so their writes
 * need none. The LAN proxy forwards either only to the paths in `KEYED_PATHS` (keyed-paths.ts).
 */
export const createKeyedRoutes = (
  app: Application,
  streamed: (request: Request) => Omit<StreamHooks, 'authorized'>,
) =>
  new Hono<ApiEnv>()
    .route(EXTENSION_LINK_PATH, createExtensionLinkedRoutes(app.browserExtension, app.link))
    .route(PANE_LINK_PATH, createPaneLinkedRoutes(app.lentPanes, app.link))
    .route('/', createHomepageStatusRoutes(app.homepage))
    .route('/', createVoiceRoutes(app.homeAssistant))
    .route('/', createPushRelayRoutes(app.push, app.link))
    .route('/', createLinkedServerRoutes(app, streamed));
