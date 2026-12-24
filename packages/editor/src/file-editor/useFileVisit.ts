import { useEffect } from 'react';

import { enteredFile, leftFile } from './jumps';

export const useFileVisit = (directory: string, path: string, shown: boolean) => {
  useEffect(() => {
    if (!shown) return undefined;

    const place = { path, line: 1, column: 1 };

    enteredFile(directory, path, () => place);

    return () => leftFile(directory, place);
  }, [directory, path, shown]);
};
