export const signalGroup = (
  child: { pid?: number; kill: (signal: NodeJS.Signals) => unknown },
  signal: NodeJS.Signals,
) => {
  try {
    if (child.pid) process.kill(-child.pid, signal);
  } catch {
    child.kill(signal);
  }
};

export const killWithGrace = (
  kill: (signal: 'SIGTERM' | 'SIGKILL') => void,
  grace: number,
  afterKill?: () => void,
) => {
  kill('SIGTERM');

  return setTimeout(() => {
    kill('SIGKILL');
    afterKill?.();
  }, grace);
};
