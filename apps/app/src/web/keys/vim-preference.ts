import { call } from '@visor/ui/api';
import { toast } from '@visor/ui/toasts/toast';
import { hc } from 'hono/client';

import type { KeybindingsApp } from '~/server/keybindings/route';
import { preferences } from '~/web/preferences/store';

const api = hc<KeybindingsApp>('/api');

let confirmed: boolean | undefined;
let toggles = 0;
let saving = Promise.resolve();

const save = async (enabled: boolean, toggle: number) => {
  if (toggle !== toggles) return;

  try {
    confirmed = (await call(api.vim.$post({ json: { enabled } }))).enabled;
  } catch (error) {
    if (toggle === toggles) {
      toast.error(`Couldn't turn ${enabled ? 'on' : 'off'} Vim mode`, { error });
    }
  }

  if (toggle === toggles && confirmed !== undefined) preferences.setState({ vim: confirmed });
};

export const setVimPreference = (enabled: boolean) => {
  const toggle = ++toggles;

  preferences.setState({ vim: enabled });
  saving = saving.then(() => save(enabled, toggle));
};

export const followVimPreference = (saved: boolean | undefined) => {
  if (saved === undefined) return;

  confirmed = saved;

  if (saved !== preferences.getState().vim) preferences.setState({ vim: saved });
};
