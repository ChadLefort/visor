import type { Project } from '@visor/shared/projects/projects';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import type { FC } from 'react';

import { useProjectActions, useProjectChatCount } from '../hooks';

type RemoveProjectProps = { project?: Project; onClose: () => void };

const ConfirmRemove: FC<{ project: Project; onClose: () => void }> = ({ project, onClose }) => {
  const actions = useProjectActions();
  const chats = useProjectChatCount(project.path);
  const count = chats.data;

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
      error={actions.error ?? chats.error}
      onConfirm={() =>
        actions.mutate({ action: 'remove', path: project.path }, { onSuccess: onClose })
      }
    >
      <p>
        {count ? `Its ${count === 1 ? 'chat is' : `${count} chats are`} deleted too. ` : ''}
        The directory and any worktrees stay on disk.
      </p>
    </ConfirmDialog>
  );
};

// Mounted per removal, so a failed one's error doesn't greet the next.
export const RemoveProject: FC<RemoveProjectProps> = ({ project, onClose }) =>
  project && <ConfirmRemove project={project} onClose={onClose} />;
