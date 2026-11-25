import { join } from 'node:path';

import { AntigravityAcpConnection } from 'pi-antigravity-acp-provider/src/acp/connection.ts';
import { AcpSessionStore } from 'pi-antigravity-acp-provider/src/acp/session-store.ts';

import { createLiveSessions } from './live';
import { relayRequest } from './relay';
import type { TurnParts } from './turn-tool';

/**
 * What a turn runs on in a test: the fake server, a session store in `folder`, and the provider's
 * stream. The chats' servers stay up until `parts.live.closeAll()`. `ask` makes the fake server put a question to the owner first.
 */
export const createFakeTurn = ({
  folder,
  ready = async () => undefined,
  ask = false,
  env = () => ({}),
}: {
  folder: string;
  ready?: TurnParts['ready'];
  ask?: boolean;
  /** What the fake server is told as each turn starts, like `FAKE_AGENT_HANG`. */
  env?: () => Record<string, string>;
}) => {
  const log = join(folder, 'agent.log');
  const store = new AcpSessionStore(join(folder, 'sessions.json'));

  const parts: TurnParts = {
    ready,
    store,
    live: createLiveSessions(),
    connect: (options) =>
      new AntigravityAcpConnection({
        ...options,
        command: process.execPath,
        args: [join(import.meta.dir, 'fake-agent.fixture.ts')],
        env: {
          ...process.env,
          FAKE_AGENT_LOG: log,
          ...(ask ? { FAKE_AGENT_ASK: '1' } : {}),
          ...env(),
        },
      }),
  };

  return { parts, log, relay: relayRequest(() => 'gemini-fake') };
};
