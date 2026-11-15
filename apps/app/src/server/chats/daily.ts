import type { SendNote } from '@visor/shared/send-notes';
import type { AgentSettings, ChatOrigin } from '@visor/shared/types';

import type { OwnerPrincipal } from '@/server/auth/principal';
import type { Engine } from '@/server/workflow/engine';

type DailyChat = {
  key: string;
  /** What starts it, like Home Assistant, before the day's date in its title. */
  name: string;
  /** The owner's day, like 2026-10-24. */
  day: string;
  description: string;
  /** What the model reads with the first message and the chat doesn't show. */
  sendNote?: SendNote;
  agent: AgentSettings;
  origin: ChatOrigin;
};

/** A day's chat title, like Heartbeat, Oct 24. */
export const dailyTitle = (name: string, day: string) =>
  `${name}, ${new Date(`${day}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;

/** A chat without a project that something starts once a day, titled for that day. */
export const startDailyChat = async (
  engine: Engine,
  { key, name, day, description, sendNote, agent, origin }: DailyChat,
  owner: OwnerPrincipal,
) => {
  await engine.admit(
    {
      key,
      source: 'local',
      kind: 'chat',
      summary: dailyTitle(name, day),
      description,
      ...(sendNote ? { sendNote } : {}),
      workspaceMode: 'folder',
      agent,
      origin,
    },
    owner,
  );
};
