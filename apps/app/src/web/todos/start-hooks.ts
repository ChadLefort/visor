import { type Todo } from '@visor/shared/todo-list';
import { todoStartRefusal } from '@visor/shared/todo-start';
import { workflowChoices } from '@visor/shared/workflow-config';
import { useRef, useState } from 'react';
import { createStore } from 'zustand';

import { useDashboardPart } from '@/web/data/dashboard';
import { useSettings } from '@/web/settings/useSettings';

import { useStartTodoWorkflow } from './hooks';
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

// How long after a press settles every Start keeps waiting, past the list redrawing around it.
const SETTLE_MS = 1_000;

/**
 * The press going on any Start on the page, and until when a settled one holds the rest. A row that
 * moves under the pointer, as one leaving a filter would, can't take a press meant for another.
 */
const startLock = createStore<{ holder?: string; until: number }>()(() => ({ until: 0 }));

/** Lets every Start go again at once, as a new visit to the app would. */
export const releaseStarts = () => startLock.setState({ holder: undefined, until: 0 });

const isHeld = () => {
  const { holder, until } = startLock.getState();

  return holder !== undefined || Date.now() < until;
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
    startLock.setState({ holder: todo.id });
    setBusy(true);

    // A refused start says why in its own toast, and the press is still there.
    void Promise.resolve(revisionOf ? revisionOf() : todo.revision)
      .then((revision) => run(revision, onStarted))
      .catch(() => {})
      .finally(() => {
        going.current = false;
        startLock.setState({ holder: undefined, until: Date.now() + SETTLE_MS });
        setBusy(false);
      });
  };

  return { press, pending: busy || start.isPending };
};
