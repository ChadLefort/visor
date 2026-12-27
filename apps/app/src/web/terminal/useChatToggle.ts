import { useState } from 'react';

import type { ActiveTerminalChatHarness } from './api';

export const useChatToggle = (id: string, harness: ActiveTerminalChatHarness | null) => {
  const [openedFor, setOpenedFor] = useState<{ id: string; harness: string }>();

  const chatOpen = Boolean(
    harness && openedFor?.id === id && openedFor.harness === harness.harness,
  );

  const toggleChat = () => {
    if (!harness) return;

    setOpenedFor(chatOpen ? undefined : { id, harness: harness.harness });
  };

  const closeChat = () => setOpenedFor(undefined);

  return { harness, chatOpen, toggleChat, closeChat };
};
