import { linkedTodo, type Todo } from '@visor/shared/todo-list';
import type { Ticket } from '@visor/shared/types';
import { StatusIcon } from '@visor/ui/ui';
import { Globe, Link2, ListTodo } from 'lucide-react';

import type { LinkChip } from './LinkChips';

/** A linked chat with its live status; one that's gone only shows its name. */
export const conversationChip = (
  key: string,
  conversations: Ticket[],
  onOpen?: (key: string) => void,
): LinkChip => {
  const chat = conversations.find((item) => item.key === key);

  return {
    id: key,
    label: chat?.summary ?? 'Chat unavailable',
    icon: chat ? <StatusIcon status={chat.status} /> : <Link2 size={14} />,
    onOpen: chat && onOpen ? () => onOpen(key) : undefined,
  };
};

// A link to a repeating to-do names its series, and opens the occurrence open now.
export const todoChip = (
  id: string,
  todos: Pick<Todo, 'id' | 'title' | 'series' | 'completedAt'>[],
  onOpen: (id: string) => void,
): LinkChip => {
  const todo = linkedTodo(todos, id);

  return {
    id,
    label: todo?.title ?? 'To-do unavailable',
    icon: <ListTodo size={14} aria-hidden="true" />,
    onOpen: todo ? () => onOpen(todo.id) : undefined,
  };
};

export const webLinkChip = (url: string): LinkChip => ({
  id: url,
  label: URL.parse(url)?.hostname ?? url,
  icon: <Globe size={14} aria-hidden="true" />,
  href: url,
});

export const webLinks = (text: string) => text.split('\n').filter(Boolean);
