import { useForm, useSelector } from '@tanstack/react-form';
import { useQueryClient } from '@tanstack/react-query';
import type { Todo } from '@visor/shared/todo-list';
import { draftForm, draftProblem } from '@visor/ui/form';
import { useState } from 'react';

import { useConversationsWith } from '@/web/archive/archive';
import { useDashboard } from '@/web/data/dashboard';

import { useTodoActions } from './hooks';
import { todoDateTime } from './todo-dates';
import { todoDraft, todoDraftProblem, todoInput } from './todo-draft';
import { refreshTodoProgress } from './todo-state';

// Tickets and chats a to-do can link, once each, with the archived ones it already links.
const useConversationChoices = (todo: Todo | undefined) => {
  const { data } = useDashboard();

  return useConversationsWith(data, todo?.conversationKeys ?? []).filter(
    (item, index, all) => all.findIndex((other) => other.key === item.key) === index,
  );
};

export const useTodoForm = (todo: Todo | undefined, onClose: () => void) => {
  // Fixed as the editor opens, so a refetched to-do doesn't replace what's being typed.
  const [defaultValues] = useState(() => todoDraft(todo));
  const [revision, setRevision] = useState(todo?.revision);

  const actions = useTodoActions(todo?.id);
  const client = useQueryClient();

  const form = useForm({
    ...draftForm(defaultValues, todoDraftProblem),
    onSubmit: async ({ value }) => {
      const input = todoInput(value);

      await actions.mutateAsync(
        revision !== undefined
          ? { action: 'edit', input: { ...input, revision } }
          : { action: 'create', input },
      );
      // A new project, ticket or instance can change where its work stands.
      void refreshTodoProgress(client);
      onClose();
    },
  });

  const pending = useSelector(form.store, (state) => state.isSubmitting);
  const canSave = useSelector(form.store, (state) => state.canSubmit);

  const problem = useSelector(form.store, (state) =>
    draftProblem(state, todoDraftProblem(state.values)),
  );

  // Completing or starting from the dialog saves a new revision, and a repeat moves the due date.
  const follow = (updated: Todo) => {
    setRevision(updated.revision);
    form.setFieldValue('due', todoDateTime(updated.dueAt, form.state.values.timeZone));
  };

  // Start sends the to-do as saved, so changes made here save first, keeping the dialog open.
  const save = async () => {
    const saved = await actions.mutateAsync({
      action: 'edit',
      input: { ...todoInput(form.state.values), revision: revision ?? 0 },
    });

    follow(saved);
    void refreshTodoProgress(client);

    return saved;
  };

  const changed = useSelector(form.store, (state) => state.isDirty);

  return {
    form,
    save,
    changed,
    error: actions.error,
    pending,
    disabled: pending,
    canSave,
    problem,
    conversations: useConversationChoices(todo),
    follow,
  };
};
