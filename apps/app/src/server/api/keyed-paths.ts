import {
  LINK_EXTENSION_AUTHORIZE,
  LINK_EXTENSION_CAPTURE,
  LINK_EXTENSION_CONVERSATIONS,
} from '@visor/shared/browser/browser-extension';
import {
  LINK_EXTENSION_CONTROL_EXECUTE,
  LINK_EXTENSION_CONTROL_LIST,
} from '@visor/shared/browser/browser-extension-control';
import { HOME_ASSISTANT_VOICE_PATH } from '@visor/shared/integrations/home-assistant';
import { HOMEPAGE_STATUS_PATH } from '@visor/shared/integrations/homepage';
import {
  LINK_ACCEPT_PATH,
  LINK_BACKEND_PATH,
  LINK_CERTIFICATE_PATH,
  LINK_CHANGED_PATH,
  LINK_CHAT_PATH,
  LINK_CHATS_PATH,
  LINK_CLAIM_PATH,
  LINK_DISMISSALS_PATH,
  LINK_FRAME_CHAT_PATH,
  LINK_FROM_VM_BUNDLE_PATH,
  LINK_FROM_VM_PATH,
  LINK_LINE_PATH,
  LINK_MEMBERSHIP_PATH,
  LINK_NOW_PATH,
  LINK_PAIR_PATH,
  LINK_RECORDS_PATH,
  LINK_REPORT_PATH,
  LINK_REPOSITORY_PATH,
  LINK_RUN_BUNDLE_PATH,
  LINK_RUN_EXEC_PATH,
  LINK_RUN_PATH,
  LINK_SYNC_PATH,
  LINK_TODO_PATH,
  LINK_VM_BUNDLE_PATH,
  LINK_VM_PATH,
} from '@visor/shared/link/link';
import {
  PUSH_CLEARED_PATH,
  PUSH_DESK_PATH,
  PUSH_DESKTOP_PATH,
  PUSH_RELAY_PATH,
} from '@visor/shared/notifications/push';
// Apart from the routes themselves, so the LAN proxy, which the desktop app bundles, doesn't
// bring every keyed route's server code with it.
import { AGENT_MCP_PATH } from '@visor/shared/tools/agent-mcp';

import { PANE_LINK_PATH, PANE_OPERATIONS } from '~/server/browser/relay/pane-relay';

// Each keyed route with the one method it answers. keyed-routes.test.ts checks this against
// `createKeyedRoutes` and the MCP route, which checks its bearer token before the API's Host gate.
export const KEYED_PATHS = new Map([
  [AGENT_MCP_PATH, 'POST'],
  [HOME_ASSISTANT_VOICE_PATH, 'POST'],
  [PUSH_RELAY_PATH, 'POST'],
  [PUSH_DESK_PATH, 'POST'],
  [PUSH_DESKTOP_PATH, 'POST'],
  [PUSH_CLEARED_PATH, 'POST'],
  [HOMEPAGE_STATUS_PATH, 'GET'],
  [LINK_ACCEPT_PATH, 'POST'],
  [LINK_SYNC_PATH, 'POST'],
  [LINK_MEMBERSHIP_PATH, 'POST'],
  [LINK_BACKEND_PATH, 'POST'],
  [LINK_CLAIM_PATH, 'POST'],
  [LINK_NOW_PATH, 'POST'],
  [LINK_CHANGED_PATH, 'POST'],
  [LINK_LINE_PATH, 'POST'],
  [LINK_CHAT_PATH, 'POST'],
  [LINK_VM_PATH, 'POST'],
  [LINK_VM_BUNDLE_PATH, 'POST'],
  [LINK_FROM_VM_PATH, 'POST'],
  [LINK_FROM_VM_BUNDLE_PATH, 'POST'],
  [LINK_CHATS_PATH, 'POST'],
  [LINK_FRAME_CHAT_PATH, 'POST'],
  [LINK_REPORT_PATH, 'POST'],
  [LINK_RUN_PATH, 'POST'],
  [LINK_RUN_BUNDLE_PATH, 'POST'],
  [LINK_RUN_EXEC_PATH, 'POST'],
  [LINK_REPOSITORY_PATH, 'POST'],
  [LINK_RECORDS_PATH, 'POST'],
  [LINK_TODO_PATH, 'POST'],
  [LINK_DISMISSALS_PATH, 'POST'],
  [LINK_PAIR_PATH, 'POST'],
  [LINK_CERTIFICATE_PATH, 'POST'],
  [LINK_EXTENSION_CONVERSATIONS, 'POST'],
  [LINK_EXTENSION_CAPTURE, 'POST'],
  [LINK_EXTENSION_AUTHORIZE, 'POST'],
  [LINK_EXTENSION_CONTROL_LIST, 'POST'],
  [LINK_EXTENSION_CONTROL_EXECUTE, 'POST'],
  ...Object.values(PANE_OPERATIONS).map(
    ({ suffix }) => [`${PANE_LINK_PATH}${suffix}`, 'POST'] as const,
  ),
]);
