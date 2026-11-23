import { createContext } from 'react';

/**
 * Code's file tree on the left, for a view in a tab that lists files of its own, like a commit's,
 * so its Files button shows and hides that one tree rather than a second one inside the view.
 */
export const CodeTreeContext = createContext<{ shown: boolean; toggle: () => void } | null>(null);
