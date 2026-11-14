import { createContext } from 'react';

/** The host's choices that shared controls need, without the app's persisted state. */
export const UiPreferencesContext = createContext({
  vim: false,
  pets: true,
  setVim: (_enabled: boolean) => {},
});
