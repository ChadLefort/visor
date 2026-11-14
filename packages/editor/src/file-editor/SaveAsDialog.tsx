import { useMutation } from '@tanstack/react-query';
import { FilePlus2 } from 'lucide-react';
import type { FC } from 'react';

import { PathDialog } from '../tree/TreeDialogs';
import { moveOnToCopy } from './session';
import type { FileSession } from './session';

type SaveAsDialogProps = { session: FileSession; onClose: () => void };

/** Save as, from the palette: the same as `:saveas`, with somewhere to type the path. */
export const SaveAsDialog: FC<SaveAsDialogProps> = ({ session, onClose }) => {
  // oxlint-disable-next-line react-doctor/query-mutation-missing-invalidation -- The session's save refreshes the tree.
  const save = useMutation({
    mutationFn: (path: string) => moveOnToCopy(session, path),
    onSuccess: onClose,
  });

  return (
    <PathDialog
      title="Save as"
      icon={FilePlus2}
      action="save"
      start={session.path}
      pending={save.isPending}
      error={save.error}
      onClose={onClose}
      onConfirm={(path) => save.mutate(path)}
    />
  );
};
