import { ChatActions } from '../chat-actions/ChatActions';
import { useChat } from '../screen/store';
import type { ChatGroup } from '../sidebar/chat-groups';
import { BulkActions } from './BulkActions';
import { usePicked } from './usePicked';

export const ActionMenus = ({ groups }: { groups: readonly ChatGroup[] }) => {
  const overlay = useChat((state) => state.overlay);
  const target = useChat((state) => state.target);
  const inList = useChat((state) => state.pane === 'sidebar');
  const picked = usePicked();

  const fitsPicked =
    picked.length > 1 && (target ? picked.some((item) => item.ticket.key === target) : inList);

  const bulk =
    overlay === 'bulk-snooze' ||
    overlay === 'bulk-remove' ||
    (overlay === 'chat-actions' && fitsPicked);

  return bulk ? <BulkActions /> : <ChatActions groups={groups} />;
};
