import type { Dashboard } from '@visor/shared/home/dashboard';
import type { Pin } from '@visor/shared/home/pins';
import { dropPlacement, stepPlacement } from '@visor/shared/order/order';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { moveProject, MoveProjectSchema, pinGroups } from '@visor/shared/projects/project-order';
import type { ProjectMove } from '@visor/shared/projects/project-order';
import type { Project } from '@visor/shared/projects/projects';
import { call } from '@visor/ui/api';
import { useState } from 'react';

import { conversations } from '~/web/data/conversations';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { confirmInto, useOptimisticChanges } from '~/web/shared/useOptimisticChanges';

export const PROJECT_TYPE = 'application/x-visor-project';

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

  const groups = pinGroups(
    shown.map(({ path }) => path),
    pinned,
  );

  const landing = (target: string) =>
    dragging ? dropPlacement(groups, dragging, target) : undefined;

  return {
    projects: shown,
    landing,
    drop: (path: string, target: string) => {
      const placement = dropPlacement(groups, path, target);

      if (placement) push({ path, ...placement });
    },
    step: (path: string, by: -1 | 1) => {
      const placement = stepPlacement(groups, path, by);

      return placement && (() => push({ path, ...placement }));
    },
    setDragging,
  };
};

export type ProjectOrder = ReturnType<typeof useProjectOrder>;
