import { useCommands } from '@visor/ui/commands/registry';
import { FilePlus } from 'lucide-react';
import { type FC, useState } from 'react';

import { NEW_FILE } from '../tab-commands';
import { parentOf } from './paths';
import { PathDialog } from './TreeDialogs';
import { useCreateFile } from './useTreeActions';

type NewFileProps = { folder: string; file?: string; onOpen: (path: string) => void };

/** New file from the palette or Space, which works with the tree hidden, beside the file showing. */
export const NewFile: FC<NewFileProps> = ({ folder, file, onOpen }) => {
  const [start, setStart] = useState<string>();
  const create = useCreateFile(folder, onOpen, () => setStart(undefined));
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
