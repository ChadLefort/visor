import type { ChatOrigin } from '@visor/shared/chats/ticket';
import type { SendNote } from '@visor/shared/composer/send-notes';
import type { AgentSettings } from '@visor/shared/models/model-options';

import type { OwnerPrincipal } from '~/server/auth/principal';
import type { Engine } from '~/server/workflow/engine';
import type { SaidBy } from '~/server/workflow/owners-word';

type DailyChat = {
  key: string;
  name: string;
  day: string;
  description: string;
  sendNote?: SendNote;
  agent: AgentSettings;
  origin: ChatOrigin;
  said?: SaidBy;
};

export const dailyTitle = (name: string, day: string) =>
  `${name}, ${new Date(`${day}T12:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;

export const startDailyChat = async (
  engine: Engine,
  { key, name, day, description, sendNote, agent, origin, said }: DailyChat,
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
      ...(said ? { said } : {}),
    },
    owner,
  );
};
