import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import type { NewChatPlace, StartVm } from '@visor/shared/chats/chats';
import { pickedRunsIn, RunsInSchema } from '@visor/shared/vms/runs-in';

import { useRead } from '../backend/useRead';

const HERE = { vm: null, choices: [] };

export const runsInAnswer = (place: NewChatPlace) => ({
  path: withQuery(API_PATHS.chatsRunIn, place),
  schema: RunsInSchema,
  wanted: place.folder !== undefined || place.ticket !== undefined,
});

export const usePickedRunsIn = (place: NewChatPlace, picked: StartVm) => {
  const known = useRead(runsInAnswer(place)) ?? HERE;
  const { choices } = known;
  const vm = pickedRunsIn(known, picked);

  return { vm, choices, label: choices.find((choice) => choice.vm === vm)?.label };
};
