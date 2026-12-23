import { RequestError } from '@visor/shared/responses';

import type { OwnerPrincipal } from '~/server/auth/principal';
import type { NewCronRun, NextCronRun } from '~/server/crons/run-chats';

import type { VmChatList } from './chat-list';
import type { VmFiles } from './files';
import { untilStopped } from './guest';
import { GUEST_RUNS_PATH } from './guest-route';
import type { Guests } from './guests';
import { cronsVmPath } from './paths';
import type { createRunsIn } from './runs-in';
import type { VmChatStarts } from './start';
import { post } from './start-post';

type Options = {
  profile: string;
  list: VmChatList;
  guests: Guests;
  starts: VmChatStarts;
  files: VmFiles;
  runsIn: ReturnType<typeof createRunsIn>;
  holds: (key: string) => Promise<boolean>;
};

type VmCronRun = NewCronRun & { prompt: string };

export const createVmCronRuns = ({
  profile,
  list,
  guests,
  starts,
  files,
  runsIn,
  holds,
}: Options) => {
  const started = async (key: string, signal?: AbortSignal) => {
    const finished = starts.finished(key);

    if (!signal) return finished;

    try {
      await untilStopped(finished, signal);
    } catch (error) {
      if (signal.aborted && !guests.signal.aborted) await starts.drop(key);

      throw error;
    }
  };

  return {
    holds,
    started,
    drop: starts.drop,
    start: async (
      { chat, prompt, project, agent, asides, ...run }: VmCronRun,
      owner: OwnerPrincipal,
      signal?: AbortSignal,
    ) => {
      const vm = project ? await runsIn.ofProject(project) : cronsVmPath(profile);

      signal?.throwIfAborted();

      await starts.start(
        {
          vm,
          content: prompt,
          mode: 'folder',
          asides,
          ...(project ? { folder: project } : {}),
          ...(agent ? { agent } : {}),
        },
        { key: chat, owner, origin: 'cron', run },
      );

      await started(chat, signal);
    },
    send: async ({ description, ...run }: NextCronRun) => {
      const vm = (await list.get(run.chat))?.vm;

      if (!vm) throw new RequestError('not-found', 'The chat this cron continues is gone.');

      const guest = await guests.to(vm, { wakes: true });
      const { content, sent } = await files.there(guest, run.chat, description);

      await post(guest, GUEST_RUNS_PATH, { ...run, description: content });
      await sent();
    },
    untilQuit: async (signal?: AbortSignal) => {
      if (!guests.signal.aborted || !signal || signal.aborted) return;

      const { promise, resolve } = Promise.withResolvers<void>();

      signal.addEventListener('abort', () => resolve(), { once: true });
      await promise;
    },
  };
};

export type VmCronRuns = ReturnType<typeof createVmCronRuns>;
