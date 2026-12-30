import { useApp } from '@visor/cli-shared/app/context';
import { toast } from '@visor/cli-shared/components/Toast';
import { attempt } from '@visor/cli-shared/hooks/useRun';

export const useBrowse = () => {
  const { chats } = useApp();

  return (target: string) =>
    attempt(async () => {
      await chats.browse(target);
      toast('Opened in browser', 'info');
    });
};
