import { MAX_LINKS } from '@visor/shared/todos/planning-links';
import { TodoInputSchema } from '@visor/shared/todos/todo-list';
import type { Todo, TodoInput } from '@visor/shared/todos/todo-list';

import { browserTimeZone } from '~/web/shared/time-zone';
import { tryParse } from '~/web/shared/try-parse';

import { todoDateTime, todoDueAt } from './todo-dates';

export type TodoDraft = Omit<TodoInput, 'dueAt' | 'urls'> & {
  due: string;
  timeZone: string;
  urlsText: string;
};

export const todoDraft = (todo?: Todo): TodoDraft => {
  const timeZone = todo?.timeZone ?? browserTimeZone();

  return {
    title: todo?.title ?? '',
    notes: todo?.notes ?? '',
    due: todoDateTime(todo?.dueAt, timeZone),
    timeZone,
    repeat: todo?.repeat,
    conversationKeys: todo?.conversationKeys ?? [],
    urlsText: todo?.urls?.join('\n') ?? '',
    ticket: todo?.ticket,
    project: todo?.project,
    start: todo?.start,
  };
};

export const todoInput = (draft: TodoDraft): TodoInput => ({
  title: draft.title.trim(),
  notes: draft.notes,
  dueAt: todoDueAt(draft.due, draft.timeZone),
  timeZone: draft.due ? draft.timeZone : undefined,
  repeat: draft.repeat,
  conversationKeys: draft.conversationKeys,
  urls: draft.urlsText
    .split('\n')
    .map((url) => url.trim())
    .filter(Boolean),
  ticket: draft.ticket,
  project: draft.project,
  start: draft.start,
});

export const todoDraftProblem = (draft: TodoDraft) => {
  if (!draft.title.trim()) return 'Give the todo a title.';

  if (draft.repeat && !draft.due) return 'Choose a due date before adding a repeat.';

  const parsed = tryParse(() => TodoInputSchema.safeParse(todoInput(draft)));

  if (!parsed) {
    return 'Choose a valid date, time and time zone. This time may be skipped or repeated by daylight saving.';
  }

  if (parsed.success) return undefined;

  const field = parsed.error.issues[0]?.path[0];

  if (field === 'urls') {
    return 'Use distinct http or https links, one per line, without usernames or passwords.';
  }

  if (field === 'conversationKeys') {
    return `Choose up to ${MAX_LINKS} distinct conversations or tickets.`;
  }

  if (field === 'repeat') return 'Choose at least one repeat day and a valid repeat time.';

  if (field === 'timeZone') return 'Use a valid time zone, such as America/New_York.';

  return parsed.error.issues[0]?.message ?? 'Check the todo details.';
};
