import type { CodeTree } from '@visor/shared/code/code';
import { useCommands } from '@visor/ui/commands/registry';
import { History } from 'lucide-react';
import { type FC, useState } from 'react';

import type { Row } from '../finder/FinderResults';
import { LocationPicker } from '../symbols/LocationPicker';
import { RECENT_FILES } from '../tab-commands';
import { recentFiles } from './file-history';

type RecentFilesProps = { folder: string; tree: CodeTree; onOpen: (path: string) => void };

const recentRows = (folder: string, tree: CodeTree): Row[] => {
  const listed = new Set(tree.files.map(({ path }) => path));

  return recentFiles(folder)
    .filter((path) => tree.truncated || listed.has(path))
    .map((path) => ({ id: path, path }));
};

/** The files opened in this project on this device, most recent first, as long as they're there. */
export const RecentFiles: FC<RecentFilesProps> = ({ folder, tree, onOpen }) => {
  const [rows, setRows] = useState<Row[]>();
  const close = () => setRows(undefined);

  useCommands([
    {
      id: RECENT_FILES,
      leader: 'leader.recent-files' as const,
      label: 'Recent files',
      icon: History,
      run: () => setRows(recentRows(folder, tree)),
    },
  ]);

  if (!rows) return null;

  return (
    <LocationPicker
      folder={folder}
      label="Recent files"
      placeholder="Filter recent files"
      rows={rows}
      onOpen={(row) => {
        close();
        onOpen(row.path);
      }}
      onClose={close}
    />
  );
};
