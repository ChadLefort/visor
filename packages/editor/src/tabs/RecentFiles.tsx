import type { CodeTree } from '@visor/shared/code/code';
import { definition } from '@visor/shared/navigation/keybindings';
import { useCommands } from '@visor/ui/commands/registry';
import { History } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';

import type { Row } from '../finder/FinderResults';
import { LocationPicker } from '../symbols/LocationPicker';
import { RECENT_FILES } from '../tab-commands';
import { recentFiles } from './file-history';

type RecentFilesProps = { directory: string; tree: CodeTree; onOpen: (path: string) => void };

const recentRows = (directory: string, tree: CodeTree): Row[] => {
  const listed = new Set(tree.files.map(({ path }) => path));

  return recentFiles(directory)
    .filter((path) => tree.truncated || listed.has(path))
    .map((path) => ({ id: path, path }));
};

export const RecentFiles: FC<RecentFilesProps> = ({ directory, tree, onOpen }) => {
  const [rows, setRows] = useState<Row[]>();
  const close = () => setRows(undefined);

  useCommands([
    {
      id: RECENT_FILES,
      leader: 'leader.recent-files' as const,
      label: definition('leader.recent-files').label,
      icon: History,
      run: () => setRows(recentRows(directory, tree)),
    },
  ]);

  if (!rows) return null;

  return (
    <LocationPicker
      directory={directory}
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
