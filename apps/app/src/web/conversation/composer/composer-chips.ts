import { createContext, use } from 'react';

/** Inside a phone composer's chips, where a status line shows its meters as rings. */
export const ComposerChipsContext = createContext(false);

export const useInComposerChips = () => use(ComposerChipsContext);
