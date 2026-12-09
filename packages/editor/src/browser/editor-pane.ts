import { createContext, useContext } from 'react';

import type { TerminalTyping } from '../run/terminal-typing';

export type EditorPane = {
  active: boolean;
  split: boolean;
  terminal?: TerminalTyping['type'];
};

const EditorPaneContext = createContext<EditorPane>({
  active: true,
  split: false,
});

export const EditorPaneProvider = EditorPaneContext.Provider;

export const useEditorPane = () => useContext(EditorPaneContext);
