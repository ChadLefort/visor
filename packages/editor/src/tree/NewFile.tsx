import { useCommands } from '@visor/ui/commands/registry';
import { FilePlus } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';

import { NEW_FILE } from '../tab-commands';
import { parentOf } from './paths';
import { PathDialog } from './TreeDialogs';
import { useCreateFile } from './useTreeActions';

type NewFileProps = { directory: string; file?: string; onOpen: (path: string) => void };

export const NewFile: FC<NewFileProps> = ({ directory, file, onOpen }) => {
  const [start, setStart] = useState<string>();
  const create = useCreateFile(directory, onOpen, () => setStart(undefined));
  const parent = parentOf(file ?? '');
  const run = () => setStart(parent ? `${parent}/` : '');

  useCommands([
    { id: NEW_FILE, leader: 'leader.new-file' as const, label: 'New file', icon: FilePlus, run },
  ]);

  if (start === undefined) return null;

  return (
    <PathDialog
      title="New file"
      icon={FilePlus}
      action="create"
      start={start}
      pending={create.isPending}
      error={create.error}
      onClose={() => {
        create.reset();
        setStart(undefined);
      }}
      onConfirm={(path) => create.mutate(path)}
    />
  );
};
