import type { ChatState } from '../screen/store';
import type { Hint } from '../window/Hints';

export const NEW_CHAT_ROW = 'new';

export const rowMenuHint = ({ pane, selected, key, open }: ChatState): Hint[] => {
  const row = selected[pane] ?? key ?? (pane === 'sidebar' ? NEW_CHAT_ROW : undefined);

  if (row === NEW_CHAT_ROW) return [];

  return [{ key: 'r', label: 'Actions', run: row ? () => open('chat-actions', row) : undefined }];
};
