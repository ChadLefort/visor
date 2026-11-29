import { createContext } from 'react';

export const LinkOpener = createContext<(href: string) => boolean>(() => false);
