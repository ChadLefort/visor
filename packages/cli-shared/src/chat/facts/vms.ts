import { useQuery } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { API_PATHS } from '@visor/shared/api/api-paths';
import { VmResults, VmsDoingSchema } from '@visor/shared/vms/vm-protocol';
import * as z from 'zod/mini';

import { answerQuery, useRead } from '../backend/useRead';

const ToolsSchema = z.object({ vm: z.boolean() });

const DOING_POLL_MS = 1000;

export const useVms = () => {
  const installed = useRead({ path: API_PATHS.tools, schema: ToolsSchema })?.vm;

  const vms = useRead({
    path: API_PATHS.vms,
    schema: VmResults.list,
    wanted: installed === true,
  });

  return { missing: installed === false, vms };
};

export const useVmDoing = (setupKey: string | undefined) => {
  const { data } = useQuery({
    ...answerQuery(useApp().chats, { path: API_PATHS.vmsDoing, schema: VmsDoingSchema }),
    enabled: setupKey !== undefined,
    refetchInterval: DOING_POLL_MS,
    staleTime: 0,
    retry: false,
  });

  return setupKey === undefined ? undefined : data?.[setupKey];
};
