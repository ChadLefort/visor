import type { RexAction, RexRespond } from '@visor/shared/rex/rex';
import type { TerminalChatKeyStep, TerminalChatSent } from '@visor/shared/terminal/terminal-chat';
import type { TerminalSize } from '@visor/shared/terminal/terminals';
import { hc } from 'hono/client';

import type { RexApp } from '~/server/rex/route';

const API = '/api';

export const rex = hc<RexApp>(API).rex;

export const REX_EVENTS_PATH = `${API}${rex.events.$path()}`;

export const actInSession = (session: string, action: RexAction) =>
  rex.sessions[':session'].actions.$post({
    param: { session: encodeURIComponent(session) },
    json: action,
  });

type ChatQuery = { sessionId?: string; agentId?: string; limit?: string };

export const rexRoutes = ({ session, block }: { session: string; block: string }) => {
  const pane = rex.blocks[':session'][':block'];
  const param = { session: encodeURIComponent(session), block: encodeURIComponent(block) };

  return {
    events: `${API}${pane.events.$path({ param, query: { snapshot: 'gzip' } })}`,
    input: (data: string) => pane.input.$post({ param, json: { data } }),
    fit: (size: TerminalSize) => pane.fit.$post({ param, json: size }),
    chatEvents: (query: ChatQuery) => `${API}${pane.chat.events.$path({ param, query })}`,
    keys: (steps: TerminalChatKeyStep[], message?: TerminalChatSent) =>
      pane.keys.$post({ param, json: { steps, message } }),
    sendNow: () => pane.chat['send-now'].$post({ param }),
    composer: () => pane.composer.$get({ param }),
    respond: (response: RexRespond) => pane.respond.$post({ param, json: response }),
  };
};
