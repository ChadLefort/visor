import { FinderDialog } from '@visor/editor/finder/Finder';
import type { FinderControlProps } from '@visor/editor/finder/Finder';
import type { FC } from 'react';

import { useCodeDirectory, useOpenCode } from './hooks';

export const HostedFinder: FC<FinderControlProps> = (props) => {
  const { folder: directory, folders: directories } = useCodeDirectory();
  const openCode = useOpenCode();

  return (
    <FinderDialog {...props} folder={directory} folders={directories.data} openCode={openCode} />
  );
};
