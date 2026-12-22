import { useTerminalDimensions } from '@opentui/react';
import { useLayoutEffect } from 'react';

import { chatLayout } from '../screen/layout';
import { useChat, useChatStore } from '../screen/store';

export const useChatLayout = () => {
  const store = useChatStore();
  const { width, height } = useTerminalDimensions();
  const sidebar = useChat((state) => state.sidebar);
  const details = useChat((state) => state.details);
  const focused = useChat((state) => state.focused);
  const pane = useChat((state) => state.pane);
  const fresh = useChat((state) => state.key === undefined);

  useLayoutEffect(() => store.getState().resize({ width, height }), [store, width, height]);

  return chatLayout({ width, height }, { sidebar, details, focused, pane, fresh });
};
