import { useQuery } from '@tanstack/react-query';
import { mentionInstances } from '@visor/shared/mentions';
import { type Todo } from '@visor/shared/todo-list';
import { todoStartRefusal } from '@visor/shared/todo-start';
import { workflowChoices } from '@visor/shared/workflow-config';
import { toast } from '@visor/ui/toast';
import { useRef, useState } from 'react';

import { useDashboardPart } from '@/web/data/dashboard';
import { useInstanceChoices } from '@/web/orchestration/instances';
import { linkOptions } from '@/web/settings/instances/link-hooks';
import { useSettings } from '@/web/settings/useSettings';

import { useStartTodoWorkflow } from './hooks';
import { openThere } from './open-there';
import { instanceRefusal, startLabel, todoInstanceChoices } from './todo-start';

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

// The other instance chosen to run it, when one is, linked still or not: one that isn't any more
// is refused here rather than by the server. Nothing until this instance's link has been read.
const useChosenInstance = (todo: Todo) => {
  const link = useQuery({ ...linkOptions, staleTime: 60_000 }).data;
  const chosen = todo.start?.instance;
  const other = link && chosen && !(link.linked && chosen === link.self) ? chosen : undefined;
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

/** The revision a press starts from, or undefined when it can't, as after a save that failed. */
type RevisionOf = () => Promise<number | undefined> | number | undefined;

/**
 * One press of Start, from the revision its label was read at, opening the conversation it
 * answers. A press while one is going does nothing, from the first press until what it started
 * has opened, so a double press or one during the save before it never starts twice.
 */
export const useStartPress = (todo: Todo, onSelect: (key: string) => void) => {
  const start = useStartTodoWorkflow(todo.id, 'run');
  const name = useInstanceNames();
  const going = useRef(false);
  const [busy, setBusy] = useState(false);

  // Work on another instance opens there, and the dialog closes after; when that instance doesn't
  // answer, the work has still started, so the toast says where.
  const open = async (
    { key, on }: { key: string; on: string | undefined },
    onStarted?: () => void,
  ) => {
    if (!on) {
      onStarted?.();
      onSelect(key);

      return;
    }

    const opened = await openThere(on, key, name(on));

    onStarted?.();

    if (!opened)
      toast.warning(`Started on ${name(on)}`, { detail: "Visor couldn't open it there." });
  };

  const run = async (revision: number | undefined, onStarted?: () => void) => {
    if (revision === undefined) return;

    const result = await start.mutateAsync({ revision });
    const on = 'on' in result && typeof result.on === 'string' ? result.on : undefined;

    await open({ key: result.key, on }, onStarted);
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
