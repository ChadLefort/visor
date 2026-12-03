import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import { hc } from 'hono/client';

import type { MacPermissionAction } from '~/desktop/mac-permissions';
import type { SetupApp } from '~/server/setup/route';
import { desktopBridge, useDesktopBridge } from '~/web/shared/desktop-bridge';

const KEY = ['desktop', 'mac-permissions'] as const;

export const useMacPermissions = () => useDesktopBridge()?.macPermission;

const setup = hc<SetupApp>('/api').setup;

const readChecks = async (signal: AbortSignal) => {
  const [checks, notification] = await Promise.all([
    call(setup.permissions.$get(undefined, { init: { signal } })),
    desktopBridge()?.notificationPermission?.() ?? Promise.resolve('unavailable'),
  ]);

  const granted = notification === 'granted';
  const unknown = notification === 'unavailable';

  return [{ permission: 'notifications' as const, ...(!unknown && { granted }) }, ...checks];
};

export const useMacPermissionChecks = () => {
  const enabled = Boolean(useMacPermissions());

  return useQuery({
    queryKey: KEY,
    queryFn: ({ signal }) => readChecks(signal),
    enabled,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
    retry: false,
  });
};

const ACTION_FAILURES: Record<MacPermissionAction['action'], string> = {
  open: "Couldn't open System Settings",
  reveal: "Couldn't show Visor in Finder",
  network: "Couldn't ask macOS for local network access",
};

export const useMacPermissionAction = () => {
  const action = useMacPermissions();
  const client = useQueryClient();

  return useMutation({
    mutationFn: async (input: MacPermissionAction) => {
      if (!action) throw new Error('Open the Mac app to manage permissions.');

      await action(input);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: KEY }),
    onError: (error, input) => toast.error(ACTION_FAILURES[input.action], { error }),
  });
};
