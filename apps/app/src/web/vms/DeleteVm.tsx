import { worksInVm } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Project } from '@visor/shared/projects/projects';
import { runsInLabel } from '@visor/shared/vms/runs-in';
import { vmHolds } from '@visor/shared/vms/vm-holds';
import type { Vm } from '@visor/shared/vms/vm-protocol';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import { toast } from '@visor/ui/toasts/toast';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useDashboard } from '~/web/data/dashboard';

import { useDeleteVm } from './hooks';

type DeleteVmProps = { vm: Vm; project: Project; disabled: boolean; onDeleted: () => void };

const LIST = new Intl.ListFormat('en', { type: 'conjunction' });

const useUsesOf = ({ folder, clone }: Vm, project: Project) => {
  const { data } = useDashboard();

  return {
    chats: conversationsOf(data)
      .filter((chat) => chat.vm === folder && worksInVm(chat))
      .map(({ summary }) => `“${summary}”`),
    others: (data?.projects ?? [])
      .filter(({ path }) => path !== project.path)
      .filter(({ path, vm }) => vm === folder || (!clone && vmHolds(folder, path)))
      .map(({ name }) => name),
  };
};

export const DeleteVm: FC<DeleteVmProps> = ({ vm, project, disabled, onDeleted }) => {
  const remove = useDeleteVm();
  const [open, setOpen] = useState(false);
  const { chats, others } = useUsesOf(vm, project);
  const label = runsInLabel(vm.folder);

  return (
    <>
      <Button
        className="button button-quiet"
        isDisabled={disabled}
        onPress={() => {
          remove.reset();
          setOpen(true);
        }}
      >
        <Trash2 size={16} aria-hidden="true" />
        Delete VM
      </Button>
      <ConfirmDialog
        isOpen={open}
        onOpenChange={setOpen}
        title={`Delete ${label}?`}
        confirmLabel="Delete VM"
        pendingLabel="Deleting..."
        pending={remove.isPending}
        error={remove.error}
        onConfirm={() =>
          remove.mutate(vm.folder, {
            onSuccess: () => {
              setOpen(false);
              onDeleted();
              toast.success(`Deleted ${label}`);
            },
          })
        }
      >
        <p>
          This deletes the VM {vm.name}, every chat inside it and their messages, archived chats
          too.
        </p>
        {chats.length > 0 && <p>Chats that go now: {LIST.format(chats)}.</p>}
        {others.length > 0 && (
          <p>
            This VM’s folder, {vm.folder}, is shared with other projects: {LIST.format(others)}.
            They lose the VM too.
          </p>
        )}
        <p>
          {vm.clone
            ? 'The project’s files on this computer stay.'
            : 'Files in its folder stay. Crons and worktrees that use this VM can’t run commands until you pick another.'}
        </p>
      </ConfirmDialog>
    </>
  );
};
