import { useCommands } from '@visor/ui/commands/registry';
import { Search } from 'lucide-react';
import { useRef } from 'react';

export const FILTER_COMMAND = { id: 'filter', icon: Search, keys: 'app.filter' } as const;

export const useFilterShortcut = () => {
  const input = useRef<HTMLInputElement>(null);

  useCommands([
    {
      ...FILTER_COMMAND,
      label: 'Filter this page',
      run: () => {
        input.current?.focus();
        input.current?.select();
      },
    },
  ]);

  return input;
};
