import { useStore } from 'zustand';

import { themeCache } from './cache';

export const useDots = () => useStore(themeCache, ({ dots }) => dots === true);
