import { call } from '@visor/ui/api';
import { hc } from 'hono/client';

import type { KeybindingsApp } from '~/server/keybindings/route';
import { preferences } from '~/web/preferences/store';

const api = hc<KeybindingsApp>('/api');

const saveVim = (enabled: boolean) => call(api.vim.$post({ json: { enabled } }));

let confirmed: boolean | undefined;
let toggles = 0;
let confirmedAt = 0;

export const setVimPreference = (enabled: boolean) => {
  const toggle = ++toggles;

  preferences.setState({ vim: enabled });
  void saveVim(enabled).then(
    (saved) => {
      if (toggle < confirmedAt) return;

      confirmed = saved.enabled;
      confirmedAt = toggle;
    },
    () => {
      if (toggle === toggles && confirmed !== undefined) preferences.setState({ vim: confirmed });
    },
  );
};

export const followVimPreference = (saved: boolean | undefined) => {
  if (saved === undefined) return;

  confirmed = saved;

  if (saved !== preferences.getState().vim) preferences.setState({ vim: saved });
};
