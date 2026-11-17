import { useQuery, useQueryClient } from '@tanstack/react-query';
import { mentionInstances } from '@visor/shared/mentions';
import { type Todo, todoStartRefusal } from '@visor/shared/todo-list';
import { workflowChoices } from '@visor/shared/workflow-config';

import { useDashboardPart } from '@/web/data/dashboard';
import { useInstanceChoices } from '@/web/orchestration/instances';
import { linkOptions } from '@/web/settings/instances/link-hooks';
import { useSettings } from '@/web/settings/useSettings';

import { useStartTodoWorkflow } from './hooks';
import { useOpenThere } from './open-there';
import { instanceRefusal, startLabel, todoInstanceChoices } from './todo-start';
import { refreshTodoProgress } from './todo-state';

/** Names linked instances by the names they give themselves, or by their hosts. */
export const useInstanceNames = () => {
  const members = useQuery({ ...linkOptions, staleTime: 60_000, select: mentionInstances }).data;

  return (url: string) =>
    members?.find((member) => member.url === url)?.name ?? URL.parse(url)?.host ?? url;
};

export const useInstanceName = (url: string | undefined) => {
  const name = useInstanceNames();

  return url ? name(url) : undefined;
};

// The other linked instance chosen to run it, when one is.
const useChosenInstance = (todo: Todo) => {
  const link = useQuery({ ...linkOptions, staleTime: 60_000 }).data;
  const chosen = todo.start?.instance;
  const other = link?.linked && chosen && chosen !== link.self ? chosen : undefined;
  const { choices } = useInstanceChoices(other ? todo.project : undefined);

  return {
    url: other,
    sync: link?.linked ? link.sync.todos : false,
    choice: todoInstanceChoices(choices).find((item) => item.url === other),
  };
};

/**
 * What Start says it starts, and why it would be refused, from what this page can tell: the to-do
 * itself, this instance's projects, and the linked instance chosen to run it.
 */
export const useStartPlan = (todo: Todo, ranBefore = false) => {
  const projects = useDashboardPart((dashboard) => dashboard.projects).data ?? [];
  const settings = useSettings().data?.settings;
  const instance = useChosenInstance(todo);
  const name = useInstanceName(instance.url);

  const refusal =
    instance.url && name
      ? (todoStartRefusal(todo) ?? instanceRefusal(name, instance.choice, instance.sync))
      : todoStartRefusal(
          todo,
          projects.map((project) => project.path),
        );

  return {
    label: startLabel(todo, projects, settings ? workflowChoices(settings) : [], ranBefore),
    refusal,
  };
};

/** One press of Start, from the revision shown, opening the conversation it answers. */
export const useStartPress = (todo: Todo, onSelect: (key: string) => void) => {
  const start = useStartTodoWorkflow(todo.id, 'run');
  const there = useOpenThere();
  const name = useInstanceNames();

  const client = useQueryClient();

  // Where its work stands is read again either way: a refused press can find it going elsewhere.
  const press = (revision?: number, onStarted?: () => void) =>
    void start
      .mutateAsync({ revision: revision ?? todo.revision })
      .then((result) => {
        onStarted?.();

        const on = 'on' in result && typeof result.on === 'string' ? result.on : undefined;

        if (on) void there.open(on, result.key, name(on));
        else onSelect(result.key);
      })
      .catch(() => {})
      .finally(() => void refreshTodoProgress(client));

  return { press, pending: start.isPending, unanswered: there.unanswered };
};
