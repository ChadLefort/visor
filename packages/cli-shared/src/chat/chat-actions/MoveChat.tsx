import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { Picker } from '@visor/cli-shared/popup/Picker';
import type { Ticket } from '@visor/shared/chats/ticket';

import { conversationActions } from '../backend/actions';
import { useProjects } from '../backend/live';
import { useChat } from '../screen/store';

type MoveChatProps = { ticket: Ticket; onLeave: () => void };

export const MoveChat = ({ ticket, onLeave }: MoveChatProps) => {
  const { chats } = useApp();
  const { toast } = useToast();
  const run = useRun();
  const open = useChat((state) => state.open);
  const projects = useProjects();

  return (
    <Picker
      title="Move to project"
      about={ticket.summary}
      wide
      empty="Visor knows no projects yet."
      onLeave={onLeave}
      items={projects.map(({ path, name }) => ({
        id: path,
        label: name,
        detail: path,
        run: () => {
          open();

          run(async () => {
            await conversationActions(chats, ticket.key).moveToProject(path);
            toast(`Moved to ${name}.`);
          });
        },
      }))}
    />
  );
};
