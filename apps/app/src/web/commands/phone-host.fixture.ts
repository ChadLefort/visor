import { createPhoneHost, type PhoneWindow } from './phone-host';

/** A page in a stand-in for the iPhone app, which keeps what the page tells it. */
export const recordingPhone = (document?: Document) => {
  const told: unknown[] = [];

  const win: PhoneWindow = {
    webkit: { messageHandlers: { visorEditor: { postMessage: (message) => told.push(message) } } },
    ...(document ? { document } : {}),
  };

  return { told, win, host: createPhoneHost(win) };
};
