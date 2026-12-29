const STOPS_ALONE = 'VISOR_VM_STOPS_ALONE';

export const letStopAlone = () => {
  process.env[STOPS_ALONE] = '1';
};

export const stopAlone = () => {
  if (process.env[STOPS_ALONE]) process.kill(process.pid, 'SIGTERM');
};
