import { DEVICE_INPUT_BATCH } from '@visor/shared/devices/devices';
import type { DeviceInput } from '@visor/shared/devices/devices';
import { call } from '@visor/ui/api';

import { devicesApi } from './api';

export const createInputSender = (id: string, report: (error: unknown) => void) => {
  let queue: DeviceInput[] = [];
  let sending = false;
  let scheduled = false;

  const send = async () => {
    scheduled = false;

    if (sending || queue.length === 0) return;

    const events = queue.slice(0, DEVICE_INPUT_BATCH);

    queue = queue.slice(events.length);
    sending = true;

    try {
      await call(devicesApi.devices[':id'].input.$post({ param: { id }, json: { events } }));
      report(undefined);
    } catch (error) {
      queue = [];
      report(error);
    } finally {
      sending = false;

      if (queue.length > 0) schedule();
    }
  };

  const schedule = () => {
    if (scheduled) return;

    scheduled = true;
    requestAnimationFrame(() => void send());
  };

  return (input: DeviceInput) => {
    const last = queue.at(-1);
    const move = input.type === 'touch' && input.phase === 'move';

    if (move && last?.type === 'touch' && last.phase === 'move') queue[queue.length - 1] = input;
    else queue.push(input);

    schedule();
  };
};
