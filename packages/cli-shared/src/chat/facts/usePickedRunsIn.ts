import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import type { NewChatPlaceSchema, StartVm } from '@visor/shared/chats/chats';
import { pickedRunsIn, RunsInSchema } from '@visor/shared/vms/runs-in';
import type * as z from 'zod/mini';

import { useRead } from '../backend/useRead';

const HERE = { vm: null, choices: [] };

type StartPlace = z.infer<typeof NewChatPlaceSchema>;

export const usePickedRunsIn = (place: StartPlace, picked: StartVm) => {
  const known = useRead({
    path: withQuery(API_PATHS.chatsRunIn, place),
    schema: RunsInSchema,
    wanted: place.folder !== undefined || place.ticket !== undefined,
  });

  const { choices } = known ?? HERE;
  const vm = pickedRunsIn(known ?? HERE, picked);

  return {
    vm,
    choices,
    label: choices.find((choice) => choice.vm === vm)?.label,
    request: picked === undefined || known ? picked && vm : picked,
  };
};
