import type { Terminal } from 'ghostty-web';

export const createTerminalInput = (
  terminal: Pick<Terminal, 'onData' | 'write'>,
  post: (data: string) => Promise<unknown>,
) => {
  let pending = '';
  let sending = false;
  let replaying = false;

  const send = async () => {
    sending = true;

    while (pending) {
      const data = pending;

      pending = '';
      await post(data);
    }

    sending = false;
  };

  const typing = terminal.onData((data) => {
    if (replaying) return;

    pending += data;

    if (!sending) void send();
  });

  return {
    // oxlint-disable-next-line visor/comments -- ghostty-web answers a program's queries through onData, and these were answered when they were asked
    replay: (output: string | Uint8Array) => {
      replaying = true;

      try {
        terminal.write(output);
      } finally {
        replaying = false;
      }
    },
    dispose: () => typing.dispose(),
  };
};
