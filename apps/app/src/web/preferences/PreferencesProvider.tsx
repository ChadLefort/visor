import { EditorLayoutContext } from '@visor/editor/layout';
import { UiPreferencesContext } from '@visor/ui/preferences/context';
import type { ReactNode } from 'react';
import { useStore } from 'zustand';

import { setVimPreference } from '@/web/keys/vim-preference';

import { layout, setSymbolMapWidth } from './layout';
import { commitSidebarWidth, setSidebarWidth, useSidebarWidth } from './sidebar-widths';
import { preferences } from './store';

const resizeNavigation = (width: number, commit = true) =>
  setSidebarWidth('navigation', width, commit);

const commitNavigation = () => commitSidebarWidth('navigation');

/** Supplies shared controls and the editor from the app's saved device choices. */
export const PreferencesProvider = ({ children }: { children: ReactNode }) => {
  const vim = useStore(preferences, (state) => state.vim);
  const pets = useStore(preferences, (state) => state.pets);
  const navigationWidth = useSidebarWidth('navigation');
  const symbolMapWidth = useStore(layout, (state) => state.symbolMapWidth);

  return (
    <UiPreferencesContext value={{ vim, pets, setVim: setVimPreference }}>
      <EditorLayoutContext
        value={{
          navigationWidth,
          symbolMapWidth,
          resizeNavigation,
          commitNavigation,
          saveSymbolMapWidth: setSymbolMapWidth,
        }}
      >
        {children}
      </EditorLayoutContext>
    </UiPreferencesContext>
  );
};
