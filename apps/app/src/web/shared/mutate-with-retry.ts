import { toast } from '@visor/ui/toasts/toast';

type Mutate<Variables> = (
  variables: Variables,
  options: { onError: (error: Error) => void },
) => void;

export const mutateWithRetry = <Variables>(
  mutate: Mutate<Variables>,
  variables: Variables,
  title: string,
) => {
  const run = () =>
    mutate(variables, { onError: (error) => toast.error(title, { error, retry: run }) });

  run();
};
