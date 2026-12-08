import { createPhoneHost } from './phone-host';
import type { PhoneWindow } from './phone-host';

export const recordingPhone = (document?: Document) => {
  const told: unknown[] = [];

  const win: PhoneWindow = {
    webkit: { messageHandlers: { visorEditor: { postMessage: (message) => told.push(message) } } },
    ...(document ? { document } : {}),
  };

  return { told, win, host: createPhoneHost(win) };
};
