import { useTerminalDimensions } from '@opentui/react';

import { useChat } from '../screen/store';
import { chatLayout } from './layout';

export const useChatLayout = () => {
  const size = useTerminalDimensions();
  const sidebar = useChat((state) => state.sidebar);
  const details = useChat((state) => state.details);
  const focused = useChat((state) => state.focused);
  const pane = useChat((state) => state.pane);
  const fresh = useChat((state) => state.key === undefined);

  return chatLayout(size, { sidebar, details, focused, pane, fresh });
};
