import { toast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';

export const attempt = (action: () => Promise<unknown>, undo?: () => void) => {
  action().catch((error: unknown) => {
    undo?.();
    toast(errorMessage(error), 'error');
  });
};

export const useRun = () => attempt;
