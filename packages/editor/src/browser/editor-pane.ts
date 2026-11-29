import { createContext, useContext } from 'react';

export type EditorPane = {
  active: boolean;
  split: boolean;
  terminal: boolean;
};

const EditorPaneContext = createContext<EditorPane>({
  active: true,
  split: false,
  terminal: false,
});

export const EditorPaneProvider = EditorPaneContext.Provider;

export const useEditorPane = () => useContext(EditorPaneContext);
