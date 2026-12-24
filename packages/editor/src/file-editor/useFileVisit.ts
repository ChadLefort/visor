import { useEffect } from 'react';

import { enteredFile, leftFile } from './jumps';

/** Puts a file shown without the text editor in the same history as the ones shown in it. */
export const useFileVisit = (directory: string, path: string, shown: boolean) => {
  useEffect(() => {
    if (!shown) return undefined;

    const place = { path, line: 1, column: 1 };

    enteredFile(directory, path, () => place);

    return () => leftFile(directory, place);
  }, [directory, path, shown]);
};
