import { useMutation } from '@tanstack/react-query';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { canChangeProject } from '@visor/shared/chats/before-worktree';
import type { Ticket } from '@visor/shared/chats/ticket';

import type { ConversationActions } from '../backend/actions';
import { ProjectPicker } from '../pickers/ProjectPicker';
import { useChat } from '../screen/store';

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
  const leave = () => open();

  if (overlay !== 'chat-project' || !canChangeProject(ticket)) return null;

  return (
    <ProjectPicker
      about={ticket.summary}
      used={ticket.repository}
      onPick={(path) => (path === ticket.repository ? leave() : changeProject(path))}
      onLeave={leave}
    />
  );
};
