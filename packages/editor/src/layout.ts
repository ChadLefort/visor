import { createContext, use } from 'react';

export const SYMBOL_MAP_WIDTH = { min: 180, max: 560 } as const;

type EditorLayout = {
  navigationWidth: number;
  symbolMapWidth: number;
  resizeNavigation: (width: number, commit?: boolean) => void;
  commitNavigation: () => void;
  saveSymbolMapWidth: (width: number) => void;
};

/** Resizing belongs to the host; the editor only knows its two pane widths. */
export const EditorLayoutContext = createContext<EditorLayout | undefined>(undefined);

export const useEditorLayout = () => {
  const layout = use(EditorLayoutContext);

  if (!layout) throw new Error('The Code view needs an EditorLayoutContext above it.');

  return layout;
};
