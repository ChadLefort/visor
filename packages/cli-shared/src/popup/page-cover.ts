import { useLayoutEffect } from 'react';
import { create } from 'zustand';

const useCovers = create<{ covers: number }>()(() => ({ covers: 0 }));

const cover = (by: number) => useCovers.setState(({ covers }) => ({ covers: covers + by }));

export const useCoverPage = () =>
  useLayoutEffect(() => {
    cover(1);

    return () => cover(-1);
  }, []);

export const usePageCovered = () => useCovers((state) => state.covers > 0);
