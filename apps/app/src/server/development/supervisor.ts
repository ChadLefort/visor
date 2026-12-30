type DevelopmentChild = {
  exited: Promise<number>;
  stop: () => void;
};

type DevelopmentDependencies = {
  launch: (open: boolean) => DevelopmentChild;
  log: (message: string) => void;
};

export const superviseDevelopment = (
  { launch, log }: DevelopmentDependencies,
  openBrowser: boolean,
) => {
  let child: DevelopmentChild | undefined;
  let stale = false;
  let restarting = false;
  let stopping = false;
  let drainFailed = false;

  const drain = () => {
    try {
      child?.stop();
    } catch {
      log('Could not request development shutdown. No replacement will start.');
      stopping = true;
      drainFailed = true;
    }
  };

  const run = async () => {
    try {
      child = launch(openBrowser);
      log(
        'Backend reload is explicit: enter r then Enter to drain and restart. This interrupts active execution; stop or pause work first. UI HMR remains automatic.',
      );

      while (true) {
        const status = await child.exited;

        if (status !== 0 || stopping || !restarting) return drainFailed ? 1 : status;

        log('Development backend drained. Starting updated code.');
        restarting = false;
        stale = false;
        child = launch(false);
      }
    } catch {
      log(
        'Development backend failed. No replacement will start; resolve the failure and launch dev again.',
      );

      return 1;
    }
  };

  return {
    exited: run(),
    changed: () => {
      if (stale || stopping) return;

      stale = true;
      log(
        'Backend source changed. The running backend still uses old code. Enter r then Enter to drain and restart; active execution will be interrupted. No automatic restart was attempted.',
      );
    },
    restart: () => {
      if (stopping || restarting) return;

      restarting = true;
      log('Restart requested: draining the owned backend before loading updated code.');
      drain();
    },
    stop: () => {
      const draining = stopping || restarting;

      stopping = true;

      if (!draining) drain();
    },
  };
};
