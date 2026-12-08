import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { KeybindingsApp } from '~/server/keybindings/route';
import { preferences } from '~/web/preferences/store';

const api = hc<KeybindingsApp>('/api');

const saveVim = (enabled: boolean) => call(api.vim.$post({ json: { enabled } }));

export const setVimMode = (vim: boolean) => preferences.setState({ vim });

// What the server last said the owner chose, and which toggle's save is the latest, so a save that
// fails puts this device back on the server's choice, and only the latest one does.
let confirmed: boolean | undefined;
let toggles = 0;
let confirmedAt = 0;

/**
 * Turns Vim mode on or off for the owner, on this device at once. The choice is the server's, so
 * when the latest save fails this device goes back to what the server last confirmed.
 */
export const setVimPreference = (enabled: boolean) => {
  const toggle = ++toggles;

  setVimMode(enabled);
  void saveVim(enabled).then(
    (saved) => {
      if (toggle < confirmedAt) return;

      confirmed = saved.enabled;
      confirmedAt = toggle;
    },
    () => {
      if (toggle === toggles && confirmed !== undefined) setVimMode(confirmed);
    },
  );
};

export const followVimPreference = (saved: boolean | undefined) => {
  if (saved === undefined) return;

  confirmed = saved;

  if (saved !== preferences.getState().vim) setVimMode(saved);
};
