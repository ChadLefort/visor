import { useCommands } from '@visor/ui/commands/registry';
import { Search } from 'lucide-react';
import { useRef } from 'react';

/** ⌘F's command on a page with a filter or search; each gives its label and how it brings it up. */
export const FILTER_COMMAND = { id: 'filter', icon: Search, keys: 'app.filter' } as const;

/** ⌘F on a page with a filter goes to its filter, ready to type over. */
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
