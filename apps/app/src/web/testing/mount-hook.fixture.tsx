import { QueryClientProvider } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';

export const mountHook = <T,>(client: QueryClient, hook: () => T): T => {
  let value: T | undefined;

  const Probe = () => {
    value = hook();

    return null;
  };

  renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <Probe />
    </QueryClientProvider>,
  );

  if (!value) throw new Error('Hook did not render.');

  return value;
};
