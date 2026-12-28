import type { Context } from '@earendil-works/chord/context';
import {
  CompactionTask,
  defineExtension,
  GenerationTask,
  hook,
  ProviderDoc,
} from '@earendil-works/pi-durable';
import type { HookApi } from '@earendil-works/pi-durable';

import { FastDoc } from '~/server/models/fast-mode';
import { readOwnedItem } from '~/server/workflow/documents';

import type { SessionFacts } from './calls';

export const createSessionFacts = () => {
  const known = new Map<string, SessionFacts>();

  const note = async (api: HookApi, context: Context) => {
    const session = (await api.snapshot(ProviderDoc, api.conversationId, context))?.sessionId;

    if (!session) return undefined;

    const { owner, item } = await readOwnedItem(api, api.conversationId, context);
    const fast = (await api.snapshot(FastDoc, owner, context))?.on === true;

    known.set(session, { chat: item?.key, fast });

    return undefined;
  };

  return {
    extension: defineExtension({
      name: 'durable.vm-model-sessions',
      hooks: [
        hook(GenerationTask, { beforeRequest: (_request, api, context) => note(api, context) }),
        hook(CompactionTask, { beforeCompact: (_compaction, api, context) => note(api, context) }),
      ],
    }),
    about: (sessionId?: string): SessionFacts =>
      (sessionId === undefined ? undefined : known.get(sessionId)) ?? { fast: false },
  };
};
