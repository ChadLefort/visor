import type { AgentSettings } from '@visor/shared/models/model-options';

import type { OwnerPrincipal } from '~/server/auth/principal';
import type { StoredItem } from '~/server/workflow/documents';
import type { Engine } from '~/server/workflow/engine';

type CronRunText = {
  chat: string;
  description: string;
  asides: string[];
  archives: boolean;
  ownersPrompt?: true;
  reportOnly?: true;
};

export type NewCronRun = CronRunText & {
  title: string;
  project?: string;
  planningSources?: StoredItem['planningSources'];
  agent?: AgentSettings;
};

export type NextCronRun = CronRunText & { id: string };

const sendNote = ({ asides, reportOnly }: Pick<CronRunText, 'asides' | 'reportOnly'>) => ({
  asides,
  ...(reportOnly ? { reportOnly } : {}),
});

type CronRunChatOptions = {
  engine: () => Pick<Engine, 'admit' | 'message'>;
  archiveWhenFinished: (chat: string, follow?: boolean) => Promise<void>;
  noteContinuedRun: (chat: string) => Promise<void>;
};

export const createCronRunChats = ({
  engine,
  archiveWhenFinished,
  noteContinuedRun,
}: CronRunChatOptions) => ({
  start: async (
    {
      chat,
      title,
      description,
      asides,
      reportOnly,
      archives,
      project,
      ownersPrompt,
      ...given
    }: NewCronRun,
    owner: OwnerPrincipal,
  ) => {
    const started = await engine().admit(
      {
        key: chat,
        source: 'local',
        kind: 'chat',
        summary: title,
        description,
        sendNote: sendNote({ asides, reportOnly }),
        sourceRepo: project,
        workspaceMode: 'folder',
        runsHere: true,
        origin: 'cron',
        ...(ownersPrompt ? { said: 'cron' as const } : {}),
        ...given,
      },
      owner,
    );

    if (archives) await archiveWhenFinished(chat);

    return started;
  },
  send: async ({ chat, id, description, archives, ownersPrompt, ...note }: NextCronRun) => {
    if (archives) await archiveWhenFinished(chat, true);

    await noteContinuedRun(chat);

    await engine().message(chat, {
      content: description,
      requestId: id,
      note: sendNote(note),
      ...(ownersPrompt ? { said: 'cron' } : {}),
    });
  },
});

export type CronRunChats = ReturnType<typeof createCronRunChats>;
