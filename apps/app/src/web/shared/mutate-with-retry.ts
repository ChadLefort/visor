import { toast } from '@visor/ui/toast';

type Mutate<Variables> = (
  variables: Variables,
  options: { onError: (error: Error) => void },
) => void;

/**
 * Asks for a change that is safe to ask for twice, like setting a value. If it fails, `title` comes
 * up as an error toast with the reason, and its Try again asks for the same change once more.
 */
export const mutateWithRetry = <Variables>(
  mutate: Mutate<Variables>,
  variables: Variables,
  title: string,
) => {
  const run = () =>
    mutate(variables, { onError: (error) => toast.error(title, { error, retry: run }) });

  run();
};
