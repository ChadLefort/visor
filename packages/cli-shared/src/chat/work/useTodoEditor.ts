import { useToast } from '@visor/cli-shared/components/Toast';
import { todoDraft, todoDraftProblem } from '@visor/shared/todos/todo-draft';
import type { TodoDraft } from '@visor/shared/todos/todo-draft';
import type { Todo } from '@visor/shared/todos/todo-list';

import { useTodos } from '../backend/live';
import { GONE_EDITOR } from '../conversation/editor';
import type { Editor } from '../conversation/editor';
import { splitTitle } from '../conversation/titled-text';
import { typedDateTime } from '../conversation/typed-time';
import { joinDrafts } from '../screen/drafts';
import { draftKeyOf, useChatStore } from '../screen/store';
import type { Editing } from '../screen/store';
import { useTodoWrites } from './useTodoWrites';

const MORNING = 'T09:00';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

const typedDue = (text: string) => {
  const typed = typedDateTime(text);

  return DAY.test(typed) ? `${typed}${MORNING}` : typed;
};

const GONE_TODO: Editor = { ...GONE_EDITOR, label: 'This todo is gone' };

const textChange = (text: string) => {
  const { title, body } = splitTitle(text);

  return { title, notes: body };
};

const TODO_WORDS = {
  tip: 'The first line is its title, the rest its notes.',
  placeholder: 'What needs doing?',
};

type Save = (text: string, change: Partial<TodoDraft>) => boolean;

const dueEditor = ({ title }: Todo, save: Save): Editor => ({
  label: `Due date for ${title}`,
  tip: 'Like 2026-12-24 09:00. Save it empty for none.',
  placeholder: 'No due date',
  blank: true,
  save: (text) => {
    const due = typedDue(text);

    return save(text, due ? { due } : { due, repeat: undefined });
  },
});

const useSave = () => {
  const store = useChatStore();
  const { toast } = useToast();
  const { add, change } = useTodoWrites();

  const added = (todo: Todo) => {
    const { overlay, target, open } = store.getState();

    if (overlay === 'work' && !target) open('work', todo.id);
  };

  return (editing: Editing, todo: Todo | undefined): Save =>
    (text, edited) => {
      const draft = { ...todoDraft(todo), ...edited };
      const problem = todoDraftProblem(draft);

      const again = () => {
        const { drafts, draft, editing: current, overlay, edit } = store.getState();
        const at = draftKeyOf({ editing });

        draft(at, joinDrafts(text, drafts[at]));

        if (!current && overlay === 'work') edit(editing);
      };

      if (problem) toast(problem, 'error');
      else if (todo) change(todo, edited, again);
      else add(draft, added, again);

      return !problem;
    };
};

export const useTodoEditor = () => {
  const saveTo = useSave();
  const todos = useTodos();

  return (editing: Editing | undefined): Editor => {
    const todo = todos.find(({ id }) => id === editing?.id);

    if (!editing || (editing.id && !todo)) return GONE_TODO;

    const save = saveTo(editing, todo);

    if (editing.what === 'due' && todo) return dueEditor(todo, save);

    return {
      label: todo ? 'Edit todo' : 'New todo',
      ...TODO_WORDS,
      save: (text) => save(text, textChange(text)),
    };
  };
};
