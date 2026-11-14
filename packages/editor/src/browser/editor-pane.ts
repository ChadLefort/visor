import { createContext, useContext } from 'react';

/** Which pane an editor is in, for what only one of them can offer at a time. */
export type EditorPane = {
  /** Keys and commands go to this one. */
  active: boolean;
  /** Whether there's another pane to close this one for. */
  split: boolean;
  /** Whether this Code view has the terminal beside its editor, which a phone's doesn't. */
  terminal: boolean;
};

// An editor anywhere else is on its own.
const EditorPaneContext = createContext<EditorPane>({
  active: true,
  split: false,
  terminal: false,
});

export const EditorPaneProvider = EditorPaneContext.Provider;

export const useEditorPane = () => useContext(EditorPaneContext);
