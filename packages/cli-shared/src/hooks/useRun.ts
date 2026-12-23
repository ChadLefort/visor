import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';

export const useRun = () => {
  const { toast } = useToast();

  return (action: () => Promise<unknown>, undo?: () => void) => {
    action().catch((error: unknown) => {
      undo?.();
      toast(errorMessage(error), 'error');
    });
  };
};
