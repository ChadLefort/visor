import { createContext, use } from 'react';

export const ComposerChipsContext = createContext(false);

export const useInComposerChips = () => use(ComposerChipsContext);
