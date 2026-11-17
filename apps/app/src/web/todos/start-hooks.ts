import { type Todo } from '@visor/shared/todo-list';
import { todoStartRefusal } from '@visor/shared/todo-start';
import { workflowChoices } from '@visor/shared/workflow-config';
import { useRef, useState } from 'react';

import { useDashboardPart } from '@/web/data/dashboard';
import { useSettings } from '@/web/settings/useSettings';

import { useStartTodoWorkflow } from './hooks';
import { startLabel } from './todo-start';

/**
 * What Start says it starts, and why it would be refused, from what this page can tell: the to-do
 * itself and this instance's projects.
 */
export const useStartPlan = (todo: Todo, ranBefore = false) => {
  const projects = useDashboardPart((dashboard) => dashboard.projects).data ?? [];
  const settings = useSettings().data?.settings;

  return {
    label: startLabel(todo, projects, settings ? workflowChoices(settings) : [], ranBefore),
    refusal: todoStartRefusal(
      todo,
      projects.map((project) => project.path),
    ),
  };
};

/** The revision a press starts from, or undefined when it can't, as after a save that failed. */
type RevisionOf = () => Promise<number | undefined> | number | undefined;

/**
 * One press of Start, from the revision its label was read at, opening the conversation it
 * answers. A press while one is going does nothing, from the first press until what it started
 * has opened, so a double press or one during the save before it never starts twice.
 */
export const useStartPress = (todo: Todo, onSelect: (key: string) => void) => {
  const start = useStartTodoWorkflow(todo.id, 'run');
  const going = useRef(false);
  const [busy, setBusy] = useState(false);

  const run = async (revision: number | undefined, onStarted?: () => void) => {
    if (revision === undefined) return;

    const { key } = await start.mutateAsync({ revision });

    onStarted?.();
    onSelect(key);
  };

  const press = (revisionOf?: RevisionOf, onStarted?: () => void) => {
    if (going.current) return;

    going.current = true;
    setBusy(true);

    // A refused start says why in its own toast, and the press is still there.
    void Promise.resolve(revisionOf ? revisionOf() : todo.revision)
      .then((revision) => run(revision, onStarted))
      .catch(() => {})
      .finally(() => {
        going.current = false;
        setBusy(false);
      });
  };

  return { press, pending: busy || start.isPending };
};
