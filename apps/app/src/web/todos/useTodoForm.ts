import { useForm, useSelector } from '@tanstack/react-form';
import { useQuery } from '@tanstack/react-query';
import { todoDateTime } from '@visor/shared/todos/todo-dates';
import { todoDraft, todoDraftProblem, todoInput } from '@visor/shared/todos/todo-draft';
import type { Todo } from '@visor/shared/todos/todo-list';
import { todoPlace } from '@visor/shared/todos/todo-start';
import { draftForm, draftProblem } from '@visor/ui/forms/form';
import { useState } from 'react';

import { useConversationsWith } from '~/web/archive/archive';
import { useDashboard } from '~/web/data/dashboard';
import { linkOptions } from '~/web/settings/instances/link-hooks';
import { draftSave } from '~/web/shared/markdown-editor/editor-save';
import { usePickedRunsIn } from '~/web/vms/hooks';

import { useTodoActions } from './hooks';

const useConversationChoices = (todo: Todo | undefined) => {
  const { data } = useDashboard();

  return useConversationsWith(data, todo?.conversationKeys ?? []).filter(
    (item, index, all) => all.findIndex((other) => other.key === item.key) === index,
  );
};

export const useTodoForm = (todo: Todo | undefined, onClose: () => void) => {
  // Fixed as the editor opens, so a refetched todo doesn't replace what's being typed.
  const [defaultValues] = useState(() => todoDraft(todo));
  const [revision, setRevision] = useState(todo?.revision);

  const actions = useTodoActions(todo?.id);

  const form = useForm({
    ...draftForm(defaultValues, todoDraftProblem),
    onSubmit: async ({ value }) => {
      const input = todoInput(value);

      await actions.mutateAsync(
        revision !== undefined
          ? { action: 'edit', input: { ...input, revision } }
          : { action: 'create', input },
      );
      onClose();
    },
  });

  const pending = useSelector(form.store, (state) => state.isSubmitting) || actions.isPending;
  const values = useSelector(form.store, (state) => state.values);
  const link = useQuery(linkOptions).data;

  const runsIn = usePickedRunsIn(
    todoPlace({ ...values, workflow: todo?.workflow }, link?.linked ? link.self : undefined),
  );

  const canSave = useSelector(form.store, (state) => state.canSubmit);

  const problem = useSelector(form.store, (state) =>
    draftProblem(state, todoDraftProblem(state.values)),
  );

  const follow = (updated: Todo) => {
    setRevision(updated.revision);
    form.setFieldValue('due', todoDateTime(updated.dueAt, form.state.values.timeZone));
  };

  const save = async () => {
    const saved = await actions.mutateAsync({
      action: 'edit',
      input: { ...todoInput(form.state.values), revision: revision ?? 0 },
    });

    follow(saved);

    return saved;
  };

  const changed = useSelector(form.store, (state) => state.isDirty);
  const error = actions.error;

  return {
    form,
    revision,
    save,
    changed,
    error,
    pending,
    disabled: pending,
    canSave,
    problem,
    saving: draftSave({ form, pending, canSave, error, problem }),
    conversations: useConversationChoices(todo),
    follow,
    runsIn,
  };
};
