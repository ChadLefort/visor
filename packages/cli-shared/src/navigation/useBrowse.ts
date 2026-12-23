import { useApp } from '@visor/cli-shared/app/context';
import { useToast } from '@visor/cli-shared/components/Toast';
import { useRun } from '@visor/cli-shared/hooks/useRun';

export const useBrowse = () => {
  const { chats } = useApp();
  const { toast } = useToast();
  const run = useRun();

  return (target: string) =>
    run(async () => {
      await chats.browse(target);
      toast('Opened in browser', 'info');
    });
};
