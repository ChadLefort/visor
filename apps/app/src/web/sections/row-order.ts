import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { PinPlaceSchema, placePin } from '@visor/shared/home/pin-places';
import type { PinPlace } from '@visor/shared/home/pin-places';
import type { Pin } from '@visor/shared/home/pins';
import { rowDrop, stepPlacement } from '@visor/shared/order/order';
import type { Placement } from '@visor/shared/order/order';
import { repositoryName } from '@visor/shared/projects/project-groups';
import { moveRow, MoveRowSchema } from '@visor/shared/sections/section-order';
import type { RowMove } from '@visor/shared/sections/section-order';
import { call } from '@visor/ui/api';
import { hc } from 'hono/client';
import { createContext, useState } from 'react';
import type { KeyboardEvent } from 'react';

import type { SectionsApp } from '~/server/sections/route';
import { deselect } from '~/web/conversation-list/store';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { refreshDashboard } from '~/web/data/update-dashboard';
import { useMoveKeys } from '~/web/order/order-drag';
import type { DragOrder, Step } from '~/web/order/order-drag';
import { useSetPin, writePinPlace } from '~/web/pins/hooks';
import { confirmInto, useOptimisticChanges } from '~/web/shared/useOptimisticChanges';

const api = hc<SectionsApp>('/api');

export const ROW_TYPE = 'application/x-visor-row';

export const pinKey = (pin: Pin) => (pin.kind === 'project' ? `project:${pin.path}` : pin.key);

export type RowOrder = DragOrder & {
  ordered: (id: string) => boolean;
  step: (id: string) => Step | undefined;
  keys: (event: KeyboardEvent<HTMLElement>, id: string) => void;
  pinning: boolean;
  pinFirst: (id: string) => void;
};

export const RowOrderContext = createContext<RowOrder | undefined>(undefined);

const withPending = (dashboard: Dashboard, moves: RowMove[], places: PinPlace[]): Dashboard => ({
  ...dashboard,
  ...(dashboard.sections
    ? { sections: moves.reduce((shown, move) => moveRow(shown, move) ?? shown, dashboard.sections) }
    : {}),
  ...(dashboard.pins
    ? { pins: places.reduce((shown, place) => placePin(shown, place) ?? shown, dashboard.pins) }
    : {}),
});

const useRowChanges = (dashboard: Dashboard | undefined) => {
  const nameOf = (key: string) =>
    (dashboard ? conversationsOf(dashboard) : []).find((item) => item.key === key)?.summary ?? key;

  const pinName = (pin: Pin) =>
    pin.kind === 'item'
      ? nameOf(pin.key)
      : (dashboard?.projects?.find((project) => project.path === pin.path)?.name ??
        repositoryName(pin.path));

  const moves = useOptimisticChanges({
    mutationKey: ['sections', 'order'],
    schema: MoveRowSchema,
    send: (move: RowMove) => call(api.sections.move.$post({ json: move })),
    confirm: (client, move) =>
      confirmInto<Dashboard>(client, DASHBOARD_KEY, (current) => ({
        ...current,
        ...(current.sections
          ? { sections: moveRow(current.sections, move) ?? current.sections }
          : {}),
      })),
    failed: ({ key }) => `move ${nameOf(key)}`,
    refresh: (client) => refreshDashboard(client, { streamed: true }),
  });

  const places = useOptimisticChanges({
    mutationKey: ['pins', 'order'],
    schema: PinPlaceSchema,
    send: writePinPlace,
    confirm: (client, _place, pins) =>
      confirmInto<Dashboard>(client, DASHBOARD_KEY, (current) => ({ ...current, pins })),
    failed: ({ pin }) => `move ${pinName(pin)}`,
    refresh: (client) => refreshDashboard(client, { streamed: true }),
  });

  return {
    moves,
    places,
    shown: dashboard && withPending(dashboard, moves.pending, places.pending),
  };
};

export const useRowOrder = (dashboard: Dashboard | undefined) => {
  const [dragging, setDragging] = useState<string>();
  const { moves, places, shown } = useRowChanges(dashboard);
  const setPin = useSetPin();

  const moveKeys = useMoveKeys(
    [
      ...(shown?.pins ?? []).map(pinKey),
      ...(shown?.sections ?? []).flatMap(({ keys }) => keys),
    ].join('\n'),
  );

  const order = (pins: readonly Pin[], excluded: ReadonlySet<string>): RowOrder => {
    const pinned = new Map(pins.map((pin) => [pinKey(pin), pin]));

    const pinnedKeys = [...pinned.keys()];

    const sections = (shown?.sections ?? []).map(({ keys }) =>
      keys.filter((key) => !excluded.has(key)),
    );

    const groups = [pinnedKeys, ...sections];
    const ordered = (id: string) => groups.some((group) => group.includes(id));

    const landing = (id: string, target: string | null) =>
      rowDrop(pinnedKeys, sections, id, target);

    const apply = (id: string, placement: Placement) => {
      const target = pinned.get(placement.target);

      if (!target) {
        moves.push({ key: id, ...placement });

        return;
      }

      places.push({
        pin: pinned.get(id) ?? { kind: 'item', key: id },
        target,
        place: placement.place,
      });
    };

    const step = (id: string) =>
      ordered(id)
        ? (by: -1 | 1) => {
            const placement = stepPlacement(groups, id, by);

            return placement && (() => apply(id, placement));
          }
        : undefined;

    return {
      ordered,
      landing: (target) => (dragging ? landing(dragging, target) : undefined),
      drop: (id, target) => {
        const placement = landing(id, target);

        if (placement) apply(id, placement);
      },
      // oxlint-disable-next-line visor/comments -- React Aria selects a row on the press that starts a drag
      // React Aria picks a row as the press that starts its drag goes down.
      setDragging: (id) => {
        if (id !== undefined) deselect(id);

        setDragging(id);
      },
      step,
      keys: (event, id) => {
        const move = step(id);

        if (move && event.target instanceof Node && event.currentTarget.contains(event.target)) {
          moveKeys(event, move);
        }
      },
      pinning: dragging !== undefined && !pinned.has(dragging),
      pinFirst: (id) => {
        const placement = landing(id, null);

        if (placement) apply(id, placement);
        else setPin.mutate({ pin: { kind: 'item', key: id }, pinned: true });
      },
    };
  };

  return { dashboard: shown, order };
};
