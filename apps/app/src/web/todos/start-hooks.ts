import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { StartVm } from '@visor/shared/chats/chats';
import { otherInstances } from '@visor/shared/composer/mentions';
import { instanceRefusal, startLabel, todoInstanceChoices } from '@visor/shared/todos/start-words';
import type { Todo } from '@visor/shared/todos/todo-list';
import { todoStartKind, todoStartRefusal } from '@visor/shared/todos/todo-start';
import { workflowChoices } from '@visor/shared/workflow/workflow-config';
import { toast } from '@visor/ui/toasts/toast';
import { useRef, useState } from 'react';

import { useDashboardPart } from '~/web/data/dashboard';
import { ticketPlace } from '~/web/jira/useStartJira';
import { useInstanceChoices } from '~/web/orchestration/instances';
import { linkOptions } from '~/web/settings/instances/link-hooks';
import { useSettings } from '~/web/settings/useSettings';
import { runsInOptions } from '~/web/vms/hooks';
import type { StartPlace } from '~/web/vms/hooks';
import { useStartQuestion } from '~/web/vms/useStartQuestion';

import { useStartTodoWorkflow } from './hooks';
import { openThere } from './open-there';
import { refreshTodoProgress } from './progress-cache';
import { holdFor, isHeld, letGo, PRESS_LIMIT_MS } from './start-hold';

export const useInstanceNames = () => {
  const members = useQuery({ ...linkOptions, select: otherInstances }).data;

  return (url: string) =>
    members?.find((member) => member.url === url)?.name ?? URL.parse(url)?.host ?? url;
};

export const useInstanceName = (url: string | undefined) => {
  const name = useInstanceNames();

  return url ? name(url) : undefined;
};

const useChosenInstance = (todo: Todo) => {
  const link = useQuery(linkOptions).data;
  const chosen = todo.start?.instance;
  const other = link && chosen && !(link.linked && chosen === link.self) ? chosen : undefined;
  const { choices } = useInstanceChoices(other ? todo.project : undefined);

  return {
    url: other,
    sync: link?.linked ? link.sync.todos : false,
    choice: todoInstanceChoices(choices).find((item) => item.url === other),
  };
};

export const useStartPlan = (todo: Todo, finished?: string) => {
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
    label: startLabel(todo, projects, settings ? workflowChoices(settings) : [], finished),
    refusal,
  };
};

export const todoPlace = (
  todo: Parameters<typeof todoStartKind>[0] & Pick<Todo, 'project' | 'start'>,
): StartPlace => {
  const kind = todoStartKind(todo);

  if (todo.start?.instance) return { mode: 'folder' };

  if (kind === 'ticket' && todo.ticket) return ticketPlace(todo.ticket);

  return {
    mode: kind === 'project' ? 'worktree' : 'folder',
    ...(todo.project ? { folder: todo.project } : {}),
  };
};

type RevisionOf = () => Promise<number | undefined> | number | undefined;

export const useStartPress = (todo: Todo, onSelect: (key: string) => void, picked?: StartVm) => {
  const { asksFirst, isChecking, question } = useStartQuestion();
  const client = useQueryClient();
  const start = useStartTodoWorkflow(todo.id);
  const name = useInstanceNames();
  const going = useRef(false);
  const [busy, setBusy] = useState(false);

  const open = async ({ key, on }: { key: string; on?: string }, onStarted?: () => void) => {
    if (!on) {
      onStarted?.();
      onSelect(key);

      return;
    }

    const opened = await openThere(on, key, name(on));

    onStarted?.();

    if (!opened) {
      toast.warning(`Started on ${name(on)}`, { detail: "Visor couldn't open it there." });
    }
  };

  const run = async (revision: number | undefined, vm: StartVm, onStarted?: () => void) => {
    if (revision === undefined) return;

    await open(
      await start.mutateAsync({ revision, ...(vm === undefined ? {} : { vm }) }),
      onStarted,
    );
  };

  const go = (vm: StartVm, revisionOf?: RevisionOf, onStarted?: () => void) => {
    if (going.current || isHeld()) return;

    going.current = true;
    holdFor(todo.id);
    setBusy(true);

    const slow = setTimeout(() => {
      letGo(todo.id);
      toast.info('Starting is taking a while', {
        detail: 'It may still be running. Where it stands shows once it answers.',
      });
      void refreshTodoProgress(client);
    }, PRESS_LIMIT_MS);

    void Promise.resolve(revisionOf ? revisionOf() : todo.revision)
      .then((revision) => run(revision, vm, onStarted))
      .catch(() => {})
      .finally(() => {
        clearTimeout(slow);
        going.current = false;
        letGo(todo.id);
        setBusy(false);
      });
  };

  const press = async (revisionOf?: RevisionOf, onStarted?: () => void) => {
    const place = todoPlace(todo);

    const runsIn =
      place.folder || place.ticket
        ? await client.query({ ...runsInOptions(place), retry: false }).catch(() => undefined)
        : undefined;

    const asked =
      runsIn &&
      asksFirst({
        runsIn,
        picked,
        start: (vm) => go(vm, revisionOf, onStarted),
      });

    if (!asked) go(picked, revisionOf, onStarted);
  };

  return { press, question, pending: busy || start.isPending || isChecking };
};
