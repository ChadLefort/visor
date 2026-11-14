import { createStore } from 'zustand';

import type { CodeViewSearch } from './search';

/** What the Code view showed last, so coming back to it opens the same file at the same line. */
const lastShown = createStore<{ search?: CodeViewSearch }>()(() => ({}));

export const rememberCodeView = (search: CodeViewSearch) => lastShown.setState({ search });

export const lastCodeView = () => lastShown.getState().search;
