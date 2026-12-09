import type { Dashboard } from '@visor/shared/home/dashboard';
import type { Pin } from '@visor/shared/home/pins';
import { repositoryName } from '@visor/shared/projects/project-groups';
import {
  dropMove,
  moveProject,
  MoveProjectSchema,
  stepMove,
} from '@visor/shared/projects/project-order';
import type { ProjectMove } from '@visor/shared/projects/project-order';
import type { Project } from '@visor/shared/projects/projects';
import { call } from '@visor/ui/api';
import { matchesAction } from '@visor/ui/keys/keymap';
import { coarsePointer } from '@visor/ui/responsive/media-query';
import { useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { isTextDropItem, useDrag, useDrop } from 'react-aria-components';

import { conversations } from '~/web/data/conversations';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { confirmInto, useOptimisticChanges } from '~/web/shared/useOptimisticChanges';

const PROJECT_TYPE = 'application/x-visor-project';

const reorder = (projects: Project[], pinned: readonly string[], move: ProjectMove) => {
  const next = moveProject(
    projects.map(({ path }) => path),
    pinned,
    move,
  );

  if (!next) return projects;

  const byPath = new Map(projects.map((project) => [project.path, project]));

  return next.flatMap((path) => byPath.get(path) ?? []);
};

export const useProjectOrder = (projects: Project[], pins: readonly Pin[]) => {
  const pinned = pins.flatMap((pin) => (pin.kind === 'project' ? [pin.path] : []));
  const [dragging, setDragging] = useState<string>();

  const { pending, push } = useOptimisticChanges({
    mutationKey: ['projects', 'order'],
    schema: MoveProjectSchema,
    send: (move: ProjectMove) => call(conversations.projects.move.$post({ json: move })),
    confirm: (client, move) =>
      confirmInto<Dashboard>(client, DASHBOARD_KEY, (dashboard) => ({
        ...dashboard,
        ...(dashboard.projects ? { projects: reorder(dashboard.projects, pinned, move) } : {}),
      })),
    failed: ({ path }) =>
      `move ${projects.find((project) => project.path === path)?.name ?? repositoryName(path)}`,
    refresh: (client) => refreshDashboard(client, { streamed: true }),
  });

  const shown = pending.reduce((list, move) => reorder(list, pinned, move), projects);
  const order = shown.map(({ path }) => path);

  const landing = (target: string) => {
    const move = dragging && dropMove(order, dragging, target);

    return move && moveProject(order, pinned, move) ? move : undefined;
  };

  return {
    projects: shown,
    landing,
    drop: (path: string, target: string) => {
      const move = dropMove(order, path, target);

      if (moveProject(order, pinned, move)) push(move);
    },
    step: (path: string, by: -1 | 1) => {
      const move = stepMove(order, pinned, path, by);

      return move && (() => push(move));
    },
    setDragging,
  };
};

export type ProjectOrder = ReturnType<typeof useProjectOrder>;

export const useProjectDrag = (path: string, order: ProjectOrder | undefined) => {
  const ref = useRef<HTMLElement>(null);

  const { dragProps, isDragging } = useDrag({
    isDisabled: !order || coarsePointer(),
    hasDragButton: true,
    getItems: () => [{ [PROJECT_TYPE]: path }],
    onDragStart: () => order?.setDragging(path),
    onDragEnd: () => order?.setDragging(undefined),
  });

  const landing = order?.landing(path);

  const { dropProps, isDropTarget } = useDrop({
    ref,
    isDisabled: !order,
    getDropOperation: (types) => (types.has(PROJECT_TYPE) && landing ? 'move' : 'cancel'),
    onDrop: ({ items }) => {
      void (async () => {
        const [item] = items.filter(isTextDropItem);

        if (item?.types.has(PROJECT_TYPE)) order?.drop(await item.getText(PROJECT_TYPE), path);
      })();
    },
  });

  return {
    ref,
    dragProps,
    dropProps,
    isDragging,
    landing: isDropTarget ? landing?.place : undefined,
  };
};

export const useMoveKeys = (order: ProjectOrder) => {
  const moved = useRef<HTMLElement>(null);
  const shown = order.projects.map(({ path }) => path).join('\n');

  // oxlint-disable-next-line visor/comments
  // React moves a group by inserting its element again, which takes focus off its header.
  useLayoutEffect(() => {
    moved.current?.focus();
    moved.current = null;
  }, [shown]);

  return (event: KeyboardEvent<HTMLElement>) => {
    const up = matchesAction(event, 'list.move-up');

    if (!up && !matchesAction(event, 'list.move-down')) return;

    const header =
      event.target instanceof HTMLElement ? event.target.closest('.project-row') : null;

    const path = header?.closest('[data-project]')?.getAttribute('data-project');
    const move = path ? order.step(path, up ? -1 : 1) : undefined;

    if (!move || !(event.target instanceof HTMLElement)) return;

    event.preventDefault();
    event.stopPropagation();
    moved.current = event.target;
    move();
  };
};
