import { FinderDialog } from '@visor/editor/finder/Finder';
import type { FinderControlProps } from '@visor/editor/finder/Finder';
import type { FC } from 'react';

import { useCodeFolder, useOpenCode } from './hooks';

export const HostedFinder: FC<FinderControlProps> = (props) => {
  const { folder, folders } = useCodeFolder();
  const openCode = useOpenCode();

  return <FinderDialog {...props} folder={folder} folders={folders.data} openCode={openCode} />;
};
