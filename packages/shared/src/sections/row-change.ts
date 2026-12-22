import type { Dashboard } from '../home/dashboard';
import { placePin } from '../home/pin-places';
import type { PinPlace } from '../home/pin-places';
import { pinKey } from '../home/pins';
import type { Pin } from '../home/pins';
import type { Placement } from '../order/order';
import { moveRow } from './section-order';
import type { RowMove } from './section-order';

export type RowChange = { kind: 'pin'; place: PinPlace } | { kind: 'row'; move: RowMove };

export const rowChange = (
  pins: readonly Pin[],
  key: string,
  { target, place }: Placement,
): RowChange => {
  const pinOf = (wanted: string) => pins.find((pin) => pinKey(pin) === wanted);
  const beside = pinOf(target);

  return beside
    ? { kind: 'pin', place: { pin: pinOf(key) ?? { kind: 'item', key }, target: beside, place } }
    : { kind: 'row', move: { key, target, place } };
};

export const withRowChange = (dashboard: Dashboard, change: RowChange): Dashboard =>
  change.kind === 'pin'
    ? { ...dashboard, pins: placePin(dashboard.pins ?? [], change.place) ?? dashboard.pins }
    : {
        ...dashboard,
        sections: moveRow(dashboard.sections ?? [], change.move) ?? dashboard.sections,
      };
