import { useQueryClient } from '@tanstack/react-query';
import { type Todo } from '@visor/shared/todo-list';
import { todoStartRefusal } from '@visor/shared/todo-start';
import { workflowChoices } from '@visor/shared/workflow-config';
import { toast } from '@visor/ui/toast';
import { useRef, useState } from 'react';

import { useDashboardPart } from '@/web/data/dashboard';
import { useSettings } from '@/web/settings/useSettings';

import { useStartTodoWorkflow } from './hooks';
import { refreshTodoProgress } from './progress-cache';
import { holdFor, isHeld, letGo, PRESS_LIMIT_MS } from './start-hold';
import { startLabel } from './todo-start';

/**
 * What Start says it starts, and why it would be refused, from what this page can tell: the to-do
 * itself and this instance's projects.
 */
export const useStartPlan = (todo: Todo, finished?: string) => {
  const projects = useDashboardPart((dashboard) => dashboard.projects).data ?? [];
  const settings = useSettings().data?.settings;

  return {
    label: startLabel(todo, projects, settings ? workflowChoices(settings) : [], finished),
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
 * has opened, so a double press or one during the save before it never starts twice. Nor does a
 * press of any other Start on the page, until a moment after.
 */
export const useStartPress = (todo: Todo, onSelect: (key: string) => void) => {
  const client = useQueryClient();
  const start = useStartTodoWorkflow(todo.id);
  const going = useRef(false);
  const [busy, setBusy] = useState(false);

  const run = async (revision: number | undefined, onStarted?: () => void) => {
    if (revision === undefined) return;

    const { key } = await start.mutateAsync({ revision });

    onStarted?.();
    onSelect(key);
  };

  const press = (revisionOf?: RevisionOf, onStarted?: () => void) => {
    if (going.current || isHeld()) return;

    going.current = true;
    holdFor(todo.id);
    setBusy(true);

    // An answer that never comes lets the other Starts go after a while, saying so, and reads where
    // the work stands so the row shows what did happen. This one stays held until it answers.
    const slow = setTimeout(() => {
      letGo(todo.id);
      toast.info('Starting is taking a while', {
        detail: 'It may still be running. Where it stands shows once it answers.',
      });
      void refreshTodoProgress(client);
    }, PRESS_LIMIT_MS);

    // A refused start says why in its own toast, and the press is still there.
    void Promise.resolve(revisionOf ? revisionOf() : todo.revision)
      .then((revision) => run(revision, onStarted))
      .catch(() => {})
      .finally(() => {
        clearTimeout(slow);
        going.current = false;
        letGo(todo.id);
        setBusy(false);
      });
  };

  return { press, pending: busy || start.isPending };
};
