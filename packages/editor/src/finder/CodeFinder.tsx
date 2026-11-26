import { useCommands } from '@visor/ui/commands/registry';
import { FileSearch, Replace, TextSearch } from 'lucide-react';
import { type ComponentType, type FC, Suspense, useState } from 'react';
import { useStore } from 'zustand';

import { editorSettings } from '../settings/store';
import { FIND_FILES, SEARCH_CODE } from '../tab-commands';
import type { FinderControlProps } from './Finder';
import type { GrepMode, Picker } from './FinderParts';
import type { GrepChoices } from './GrepFilters';

const REPLACE_CODE = 'replace-code';

type CodeFinderProps = {
  /** `FinderDialog`, given where the owner is. It only mounts, and asks, once the finder opens. */
  Finder: ComponentType<FinderControlProps>;
};

/** FFF's fuzzy file finder and live grep. */
export const CodeFinder: FC<CodeFinderProps> = ({ Finder: OpenFinder }) => {
  const [picker, setPicker] = useState<Picker>();
  const [mounted, setMounted] = useState(false);
  const [grep, setGrep] = useState<GrepMode>('plain');
  const [choices, setChoices] = useState<GrepChoices>({});
  const [wantsReplace, setWantsReplace] = useState(false);
  const canReplace = useStore(editorSettings, ({ inApp }) => inApp);
  const replacing = canReplace && wantsReplace;

  const choosePicker = (next: Picker | undefined) => {
    if (next) setMounted(true);

    setPicker(next);
  };

  // The other picker's shortcut switches to it; the same one closes the finder.
  const toggle = (next: Picker) => choosePicker(picker === next ? undefined : next);

  const chooseReplacing = (next: boolean) => {
    setWantsReplace(next);

    if (next && grep === 'fuzzy') setGrep('plain');
  };

  useCommands([
    {
      id: FIND_FILES,
      label: 'Find files',
      icon: FileSearch,
      keys: 'app.find-files',
      run: () => toggle('files'),
    },
    {
      id: SEARCH_CODE,
      label: 'Search code',
      icon: TextSearch,
      keys: 'app.search-code',
      run: () => {
        if (picker !== 'grep') setWantsReplace(false);

        toggle('grep');
      },
    },
    // With editing off, finding is all there is.
    ...(canReplace
      ? [
          {
            id: REPLACE_CODE,
            label: 'Replace in files',
            icon: Replace,
            keys: 'app.replace-code' as const,
            run: () => {
              chooseReplacing(true);
              choosePicker(picker === 'grep' && replacing ? undefined : 'grep');
            },
          },
        ]
      : []),
  ]);

  if (!mounted) return null;

  return (
    <Suspense fallback={null}>
      <OpenFinder
        isOpen={Boolean(picker)}
        picker={picker}
        onPicker={choosePicker}
        grep={grep}
        onGrep={setGrep}
        choices={choices}
        onChoices={setChoices}
        replacing={replacing && picker === 'grep'}
        onReplacing={chooseReplacing}
        canReplace={canReplace}
        onClose={() => setPicker(undefined)}
      />
    </Suspense>
  );
};
