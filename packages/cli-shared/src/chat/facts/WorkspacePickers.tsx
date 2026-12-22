import { useMutation } from '@tanstack/react-query';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { canChangeProject, canChangeRuntime } from '@visor/shared/chats/before-worktree';
import type { ChatRuntimeInput, Ticket } from '@visor/shared/chats/ticket';
import { ticketRunsInChoices, ticketRunsInId } from '@visor/shared/vms/runs-in';

import type { ConversationActions } from '../backend/actions';
import { ProjectPicker } from '../pickers/ProjectPicker';
import { RuntimePicker } from '../pickers/RuntimePicker';
import { useChat } from '../screen/store';
import { useVms } from './vms';

type TicketRuntimePickerProps = {
  ticket: Ticket;
  onPick: (runtime: ChatRuntimeInput) => void;
  onLeave: () => void;
};

const TicketRuntimePicker = ({ ticket, onPick, onLeave }: TicketRuntimePickerProps) => (
  <RuntimePicker
    about={ticket.summary}
    choices={ticketRunsInChoices(ticket, useVms())}
    picked={ticketRunsInId(ticket)}
    onPick={({ runtime, vm }) => onPick({ workspaceRuntime: runtime, vm })}
    onLeave={onLeave}
  />
);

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

  if (overlay !== 'chat-runtime' || !canChangeRuntime(ticket)) return null;

  return <TicketRuntimePicker ticket={ticket} onPick={changeRuntime} onLeave={leave} />;
};
