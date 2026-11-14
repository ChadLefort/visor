import type { Project, Ticket } from '@visor/shared/types';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import type { FC } from 'react';

import { useArchivedMatches } from '@/web/archive/archive';

import { useProjectActions } from '../hooks';

const ARCHIVED_LIMIT = 200;

type RemoveProjectProps = {
  /** The project being removed, while its confirmation is open. */
  project?: Project;
  /** Every chat; the ones in the project go with it. */
  chats: Ticket[];
  onClose: () => void;
};

type ConfirmRemoveProps = { project: Project; count: number; onClose: () => void };

const ConfirmRemove: FC<ConfirmRemoveProps> = ({ project, count: open, onClose }) => {
  const actions = useProjectActions();

  // Its archived chats go too, which the dashboard doesn't list.
  const archived = useArchivedMatches({ q: project.path, limit: ARCHIVED_LIMIT }).data ?? [];
  const count = open + archived.filter((chat) => chat.repository === project.path).length;

  return (
    <ConfirmDialog
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`Remove ${project.name}?`}
      confirmLabel="Remove"
      pendingLabel="Removing..."
      pending={actions.isPending}
      error={actions.error}
      onConfirm={() =>
        actions.mutate({ action: 'remove', path: project.path }, { onSuccess: onClose })
      }
    >
      <p>
        {count ? `Its ${count === 1 ? 'chat is' : `${count} chats are`} deleted too. ` : ''}
        The folder and any worktrees stay on disk.
      </p>
    </ConfirmDialog>
  );
};

// Mounted per removal, so a failed one's error doesn't greet the next.
export const RemoveProject: FC<RemoveProjectProps> = ({ project, chats, onClose }) =>
  project && (
    <ConfirmRemove
      project={project}
      count={chats.filter((chat) => chat.repository === project.path).length}
      onClose={onClose}
    />
  );
