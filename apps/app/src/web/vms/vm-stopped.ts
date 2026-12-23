import { ApiError } from '@visor/ui/api';

export const isVmStopped = (error: unknown) =>
  error instanceof ApiError && error.code === 'vm-stopped';
