import { createContext } from 'react';

export const UiPreferencesContext = createContext({
  vim: false,
  pets: true,
  setVim: (_enabled: boolean) => {},
});
