type DevelopmentChild = {
  exited: Promise<number>;
  stop: () => void;
};

type DevelopmentDependencies = {
  launch: (open: boolean) => DevelopmentChild;
  log: (message: string) => void;
};

type DevelopmentState = {
  child?: DevelopmentChild;
  stopping: boolean;
  restarting: boolean;
  stale: boolean;
  draining: boolean;
  drainFailed: boolean;
};

const requestDrain = (state: DevelopmentState, dependencies: DevelopmentDependencies) => {
  if (state.draining) return;

  state.draining = true;

  try {
    if (!state.child) throw new Error('No development backend is running.');

    state.child.stop();
  } catch {
    dependencies.log('Could not request development shutdown. No replacement will start.');
    state.stopping = true;
    state.drainFailed = true;
  }
};

const runDevelopment = async (
  state: DevelopmentState,
  dependencies: DevelopmentDependencies,
  open: boolean,
) => {
  try {
    state.child = dependencies.launch(open);
    dependencies.log(
      'Backend reload is explicit: enter r then Enter to drain and restart. This interrupts active execution; stop or pause work first. UI HMR remains automatic.',
    );

    while (true) {
      const status = await state.child.exited;

      if (status !== 0 || state.stopping || !state.restarting) {
        return state.drainFailed ? 1 : status;
      }

      dependencies.log('Development backend drained. Starting updated code.');
      state.restarting = false;
      state.stale = false;
      state.draining = false;
      state.child = dependencies.launch(false);
    }
  } catch {
    dependencies.log(
      'Development backend failed. No replacement will start; resolve the failure and launch dev again.',
    );

    return 1;
  }
};

export const superviseDevelopment = (dependencies: DevelopmentDependencies, open: boolean) => {
  const state: DevelopmentState = {
    stopping: false,
    restarting: false,
    stale: false,
    draining: false,
    drainFailed: false,
  };

  return {
    exited: runDevelopment(state, dependencies, open),
    changed: () => {
      if (state.stale || state.stopping) return;

      state.stale = true;
      dependencies.log(
        'Backend source changed. The running backend still uses old code. Enter r then Enter to drain and restart; active execution will be interrupted. No automatic restart was attempted.',
      );
    },
    restart: () => {
      if (state.stopping || state.restarting) return;

      state.restarting = true;
      dependencies.log(
        'Restart requested: draining the owned backend before loading updated code.',
      );
      requestDrain(state, dependencies);
    },
    stop: () => {
      state.stopping = true;
      requestDrain(state, dependencies);
    },
  };
};
