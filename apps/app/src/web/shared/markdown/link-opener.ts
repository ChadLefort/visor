import { createContext } from 'react';

/**
 * Opens a link the app can show itself, like a linked instance's page, and says whether it did. One
 * it doesn't take goes where links go.
 */
export const LinkOpener = createContext<(href: string) => boolean>(() => false);
