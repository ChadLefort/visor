import { createStore } from 'zustand';

import type { CodeViewSearch } from './search';

const lastShown = createStore<{ search?: CodeViewSearch }>()(() => ({}));

export const rememberCodeView = (search: CodeViewSearch) => lastShown.setState({ search });

export const lastCodeView = () => lastShown.getState().search;
