import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { placeRequest } from '@visor/shared/chats/chat-place';
import { pickedRunsIn, RunsInSchema } from '@visor/shared/vms/runs-in';

import { useRead } from '../backend/useRead';
import type { Where } from '../drafts/setup';
import { useChat } from '../screen/store';

const HERE = { vm: null, choices: [] };

export const useRunsIn = (where: Where) => {
  const picked = useChat(({ setup }) => setup.vm);
  const changeSetup = useChat((state) => state.changeSetup);
  const place = placeRequest(where.project, where.place);

  const known = useRead({
    path: withQuery(API_PATHS.chatsRunIn, place),
    schema: RunsInSchema,
    wanted: place.folder !== undefined,
  });

  const { choices } = known ?? HERE;
  const vm = pickedRunsIn(known ?? HERE, picked);

  return {
    vm,
    choices,
    label: choices.find((choice) => choice.vm === vm)?.label,
    request: picked === undefined || known ? picked && vm : picked,
    pick: (next: string | null) => changeSetup((setup) => ({ ...setup, where, vm: next })),
  };
};
