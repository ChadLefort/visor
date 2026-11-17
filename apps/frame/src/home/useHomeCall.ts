import type { FrameEntity, FrameHomeCall } from '@visor/shared/frame';

import { runHomeCall } from '../data/actions';
import { useHeld } from './useHeld';

/** The call that turns `entity`, or the part `data` names, on or off. */
export const switchCall = (
  entity: string,
  on: boolean,
  data?: FrameHomeCall['data'],
): FrameHomeCall => ({ entity, service: on ? 'turn_on' : 'turn_off', ...(data ? { data } : {}) });

/**
 * An entity's state as the frame shows it: what the owner just asked for, at once, until Home
 * Assistant reports a change or the wait runs out, and what it was again if the call failed.
 * Sensitive entities never change ahead of Home Assistant, since they ask first.
 */
export const useHomeCall = (entity: FrameEntity) => {
  const held = useHeld(entity.state);
  const on = held.value === 'on';

  /** Sends the call, showing `optimistic` meanwhile; answers whether Home Assistant took it. */
  const send = async (call: FrameHomeCall, optimistic?: string) => {
    const settle =
      optimistic !== undefined && !entity.sensitive ? held.hold(optimistic) : undefined;

    const ok = await runHomeCall(call, entity.name);

    return settle ? settle(ok) : ok;
  };

  return {
    state: held.value,
    send,
    /** Turns it off when it shows on, else on. */
    toggle: () => void send(switchCall(entity.id, !on), on ? 'off' : 'on'),
  };
};
