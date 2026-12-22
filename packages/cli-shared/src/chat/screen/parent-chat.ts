import type { ChatState } from './store';

export const parentChat = ({ key = '', asides, openChat }: ChatState) => {
  const parent = asides[key];

  return parent && { summary: parent.summary, open: () => openChat(parent.key) };
};
