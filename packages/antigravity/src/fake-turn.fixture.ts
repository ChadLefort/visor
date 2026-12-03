import { join } from 'node:path';

import { AntigravityAcpConnection } from 'pi-antigravity-acp-provider/src/acp/connection.ts';
import { AcpSessionStore } from 'pi-antigravity-acp-provider/src/acp/session-store.ts';

import { relayRequest } from './relay';
import type { TurnParts } from './turn-tool';

export const createFakeTurn = ({
  folder: directory,
  ready = async () => undefined,
  ask = false,
  env = () => ({}),
}: {
  folder: string;
  ready?: TurnParts['ready'];
  ask?: boolean;
  env?: () => Record<string, string>;
}) => {
  const log = join(directory, 'agent.log');
  const store = new AcpSessionStore(join(directory, 'sessions.json'));

  const parts: TurnParts = {
    ready,
    store,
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
