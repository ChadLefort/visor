import { useMutation, useQueryClient } from '@tanstack/react-query';
import { WORKSPACE_KEY } from '@visor/editor/workspace/workspace-key';
import { REVIEW_STORAGE_KEY } from '@visor/shared/git/viewed-files';
import { clearPersistedStores } from '@visor/ui/state/persisted';
import { toast } from '@visor/ui/toasts/toast';

import { BROWSER_HISTORY_KEY } from '~/web/browser/history-key';
import { RECENT_FOLDERS_KEY } from '~/web/chats/links/recent-folders-key';
import { dropUnsent } from '~/web/chats/unsent-chat';
import { dropLiveDrafts } from '~/web/conversation/composer/live-drafts';
import { STASH_KEY } from '~/web/conversation/composer/stash-key';
import { unsubscribePush } from '~/web/notifications/push-subscription';
import { SAVED_PANES_KEY } from '~/web/panes/saved/saved-key';
import { panes } from '~/web/panes/window/load-stage';
import { paneWindow } from '~/web/panes/window/pane-window';
import { preferences } from '~/web/preferences/store';
import { dropUnsentText } from '~/web/shared/unsent-text/unsent-text';

import { signOut } from './auth-client';
import { replaceSession } from './session-cache';

// What the owner wrote or opened on this device, which whoever uses the browser next shouldn't
// find. How the app looks and is laid out stays, and so do comment snippets: they're written to be
// used again, and signing back in shouldn't mean writing them again.
const WRITTEN_HERE = [
  REVIEW_STORAGE_KEY,
  STASH_KEY,
  RECENT_FOLDERS_KEY,
  BROWSER_HISTORY_KEY,
  WORKSPACE_KEY,
  SAVED_PANES_KEY,
];

const dropPanes = async () => {
  const { split, closed } = paneWindow.getState();

  if (split || closed.length > 0) await (await panes()).dissolve();
};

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
    onError: (error) => toast.error("Couldn't sign out", { error }),
    onSuccess: async () => {
      await dropPanes();
      clearPersistedStores(WRITTEN_HERE);
      await replaceSession(client, { authenticated: false, requiresAuth: true, owner: null });
      // oxlint-disable-next-line visor/comments -- last, since an open page keeps its text until the session is gone
      dropLiveDrafts();
      dropUnsent();
      dropUnsentText();
    },
  });
};
