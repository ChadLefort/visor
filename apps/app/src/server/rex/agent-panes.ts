import { basename } from 'node:path';

import { LIVE_ACTIVITY_LIMITS } from '@visor/shared/notifications/push';
import type { AgentPaneActivity } from '@visor/shared/notifications/push';
import { maskSecrets } from '@visor/shared/secret-text';
import { chatHarnessForProgram, chatHarnessInfo } from '@visor/shared/terminal/terminal-chat';

import { clip } from '~/server/chats/text';

import type { RexPaneInfo } from './bridge';

// oxlint-disable-next-line visor/comments
// An agent rests between turns, so its row stays this long after it stops. Leaving at once would end the Live
// Activity and start a new one, with its alert, when the owner answers from the Mac.
const HOLD_MS = 30_000;

// oxlint-disable-next-line visor/comments
// The relay and Apple read what an activity shows, so what looks like a secret is masked first.
const shown = (text: string, limit: number) => clip(maskSecrets(text), limit);

const STAGES = { running: 'Working', blocked: 'Needs you' } as const;

const rowStatus = ({ status }: RexPaneInfo) =>
  status === 'working' ? 'running' : status === 'blocked' ? 'blocked' : undefined;

export const agentPaneActivity = (
  key: string,
  info: RexPaneInfo,
  since: number,
): AgentPaneActivity | undefined => {
  const harness = chatHarnessForProgram(info.program);
  const status = rowStatus(info);

  if (!harness || !status) return undefined;

  const { name } = chatHarnessInfo(harness);
  const directory = info.cwd ? basename(info.cwd) : undefined;

  return {
    key,
    title: shown(info.title || name, LIVE_ACTIVITY_LIMITS.title),
    stage: STAGES[status],
    status,
    detail: shown(directory ? `${name} in ${directory}` : name, LIVE_ACTIVITY_LIMITS.detail),
    since: new Date(since).toISOString(),
  };
};

export const createAgentPanes = () => {
  const rows = new Map<string, AgentPaneActivity>();
  const leaving = new Map<string, ReturnType<typeof setTimeout>>();
  let read = false;

  const leave = (block: string) => {
    if (!rows.has(block) || leaving.has(block)) return;

    const timer = setTimeout(() => {
      leaving.delete(block);
      rows.delete(block);
    }, HOLD_MS);

    timer.unref?.();
    leaving.set(block, timer);
  };

  return {
    list: () => (read ? [...rows.values()] : undefined),
    since: (block: string) => {
      const row = rows.get(block);

      return row ? Date.parse(row.since) : undefined;
    },
    saw: (block: string, row: AgentPaneActivity | undefined) => {
      if (!row) return leave(block);

      clearTimeout(leaving.get(block));
      leaving.delete(block);
      rows.set(block, row);
    },
    seeded: () => {
      read = true;
    },
    lost: () => {
      for (const block of rows.keys()) leave(block);
    },
  };
};

export type AgentPanes = ReturnType<typeof createAgentPanes>;
