import { createContext } from 'react';

/** Whether this is already inside a link, where another link can't be nested. */
export const InsideLink = createContext(false);
