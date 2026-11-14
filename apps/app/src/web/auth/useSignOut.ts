import { useMutation, useQueryClient } from '@tanstack/react-query';
import { clearPersistedStores } from '@visor/ui/state/persisted';
import { toast } from '@visor/ui/toast';

import { unsubscribePush } from '@/web/notifications/push-subscription';
import { preferences } from '@/web/preferences/store';

import { signOut } from './auth-client';
import { replaceSession } from './session-cache';

// What the owner wrote or opened on this device, which whoever uses the browser next shouldn't
// find. How the app looks and is laid out stays, and so do comment snippets: they're written to be
// used again, and signing back in shouldn't mean writing them again.
const WRITTEN_HERE = [
  'visor:review:state',
  'visor:composer:stash',
  'visor:chats:recent-folders',
  'visor:browser:history',
  'visor:code:workspace',
];

// Before signing out, while the server still takes it from its owner: a device left subscribed
// would go on showing chat summaries and reminders to whoever holds it.
const stopNotifications = async () => {
  if (!preferences.getState().notifications) return;

  await unsubscribePush().catch(() => {
    // The server drops a device it can no longer reach; signing out goes ahead either way.
  });
  preferences.setState({ notifications: false });
};

export const useSignOut = () => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      await stopNotifications();

      return signOut();
    },
    retry: false,
    onError: (error) => toast.error("Couldn't sign out", { error }),
    onSuccess: () => {
      clearPersistedStores(WRITTEN_HERE);

      return replaceSession(client, { authenticated: false, requiresAuth: true, owner: null });
    },
  });
};
