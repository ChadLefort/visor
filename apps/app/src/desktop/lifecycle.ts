export type DesktopLifetime = {
  rejectNewRequests: () => void;
  close: () => Promise<void>;
};

export const createDesktopLifecycle = (application: DesktopLifetime, nativeQuit: () => void) => {
  let state: 'running' | 'closing' | 'closed' | 'failed' = 'running';
  let pending: Promise<void> | undefined;

  const assertRunning = () => {
    if (state !== 'running') throw new Error('Desktop is shutting down.');
  };

  const shutdown = () => {
    if (pending) return pending;

    state = 'closing';
    let gateFailed = false;
    let gateError: unknown;

    pending = Promise.resolve()
      .then(async () => {
        if (gateFailed) throw gateError;

        await application.close();
        state = 'closed';
        nativeQuit();
      })
      .catch((error: unknown) => {
        state = 'failed';
        throw error;
      });

    // Publish the shared promise before gating, which may trigger another quit event.
    try {
      application.rejectNewRequests();
    } catch (error) {
      state = 'failed';
      gateFailed = true;
      gateError = error;
    }

    return pending;
  };

  return {
    assertRunning,
    shutdown,
    get state() {
      return state;
    },
  };
};
