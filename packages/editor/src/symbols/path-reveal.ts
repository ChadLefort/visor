import { createContext } from 'react';

/**
 * Shows a file or folder in the Code view's tree. Only the Code view has a tree, so an editor shown
 * anywhere else has nothing here and its breadcrumbs' path is plain text.
 */
export const PathRevealContext = createContext<((path: string) => void) | undefined>(undefined);
