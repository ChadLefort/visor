import { useMutation } from '@tanstack/react-query';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { canChangeProject, canChangeRuntime } from '@visor/shared/chats/before-worktree';
import { WorkspaceRuntimeSchema } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { OWN_VM, vmsHolding } from '@visor/shared/vms/runs-in';

import type { ConversationActions } from '../backend/actions';
import { ProjectPicker } from '../pickers/ProjectPicker';
import { RuntimePicker } from '../pickers/RuntimePicker';
import { useChat } from '../screen/store';
import { useVms } from './vms';

type VmPickerProps = { ticket: Ticket; onPick: (vm?: string) => void; onLeave: () => void };

const VmPicker = ({ ticket, onPick, onLeave }: VmPickerProps) => {
  const holding = vmsHolding(useVms().vms ?? [], ticket.repository);

  return (
    <Picker
      title="VM"
      about={ticket.summary}
      searchable={false}
      initial={ticket.vm}
      empty=""
      onLeave={onLeave}
      items={[
        {
          id: 'own',
          label: OWN_VM.label,
          detail: OWN_VM.description,
          current: ticket.vm === undefined,
          run: () => onPick(),
        },
        ...holding.map(({ folder }) => ({
          id: folder,
          label: repositoryName(folder),
          detail: folder,
          current: folder === ticket.vm,
          run: () => onPick(folder),
        })),
      ]}
    />
  );
};

const useChange = <Input,>(what: string, change: (input: Input) => Promise<unknown>) => {
  const { toast } = useToast();
  const open = useChat((state) => state.open);

  const { mutate } = useMutation({
    mutationFn: change,
    onError: (error) => toast(`Couldn't change the ${what}. ${errorMessage(error)}`, 'error'),
  });

  return (input: Input) => {
    open();
    mutate(input);
  };
};

type WorkspacePickersProps = { ticket: Ticket; actions: ConversationActions };

export const WorkspacePickers = ({ ticket, actions }: WorkspacePickersProps) => {
  const overlay = useChat((state) => state.overlay);
  const open = useChat((state) => state.open);
  const changeProject = useChange('project', actions.setProject);
  const changeRuntime = useChange('runtime', actions.setRuntime);
  const leave = () => open();

  if (overlay === 'chat-project' && canChangeProject(ticket)) {
    return (
      <ProjectPicker
        about={ticket.summary}
        used={ticket.repository}
        onPick={(path) => (path === ticket.repository ? leave() : changeProject(path))}
        onLeave={leave}
      />
    );
  }

  if (!canChangeRuntime(ticket)) return null;

  if (overlay === 'chat-runtime') {
    return (
      <RuntimePicker
        about={ticket.summary}
        runtimes={WorkspaceRuntimeSchema.options}
        runtime={ticket.workspaceRuntime ?? 'host'}
        onPick={(workspaceRuntime) => changeRuntime({ workspaceRuntime })}
        onLeave={leave}
      />
    );
  }

  if (overlay !== 'chat-vm') return null;

  return (
    <VmPicker
      ticket={ticket}
      onPick={(vm) => changeRuntime({ workspaceRuntime: 'vm', vm })}
      onLeave={leave}
    />
  );
};
