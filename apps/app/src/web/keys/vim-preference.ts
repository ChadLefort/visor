import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { KeybindingsApp } from '~/server/keybindings/route';
import { preferences } from '~/web/preferences/store';

const api = hc<KeybindingsApp>('/api');

const saveVim = (enabled: boolean) => call(api.vim.$post({ json: { enabled } }));

/** Vim mode as this device last had it, so it's right before the dashboard loads. */
const vimModeOn = () => preferences.getState().vim;

/** Vim mode on this device only, as a test page sets it. */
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

/**
 * Follows the server's choice once it has one. Before then a browser with Vim mode on hands it to
 * the server, so turning it on before it was shared isn't lost; a hand-off that fails is tried
 * again on the next load, since the server still has no choice.
 */
export const followVimPreference = (saved: boolean | undefined) => {
  if (saved === undefined) {
    if (vimModeOn()) void saveVim(true).catch(() => undefined);

    return;
  }

  confirmed = saved;

  if (saved !== vimModeOn()) setVimMode(saved);
};
