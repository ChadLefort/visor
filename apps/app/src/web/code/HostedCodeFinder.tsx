import { CodeFinder, Finder, type FinderControlProps } from '@visor/editor/finder/CodeFinder';
import type { FC } from 'react';

import { useCodeFolder, useOpenCode } from './hooks';

const HostedFinder: FC<FinderControlProps> = (props) => {
  const { folder, folders } = useCodeFolder();
  const openCode = useOpenCode();

  return <Finder {...props} folder={folder} folders={folders.data} openCode={openCode} />;
};

/** The finder, opening in the folder the owner is in and leading to the Code view. */
export const HostedCodeFinder = () => <CodeFinder Finder={HostedFinder} />;
