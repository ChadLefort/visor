import type { CodeTree } from '@visor/shared/code/code';
import { useCommands } from '@visor/ui/commands/registry';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useEffect, useSyncExternalStore } from 'react';

import { draftKey, readDraft } from '../file-editor/drafts';
import type { HistoryDirection } from '../file-editor/file-opener';
import { canStepFile, stepFile, watchJumps } from '../file-editor/jumps';
import type { Jump } from '../file-editor/jumps';
import { useEditorHost } from '../host';
import { FILE_BACK, FILE_FORWARD } from '../tab-commands';

// A file still kept comes back scrolled as it was, which going to its line would undo.
const keepsPlace = (directory: string, { path, line }: Jump) => {
  const state = readDraft(draftKey(directory, path))?.state;

  return state?.doc.lineAt(state.selection.main.head).number === line;
};

/** Back and forward through the files shown, offered only while there is one to go to. */
export const useFileSteps = (
  directory: string | undefined,
  file: string | undefined,
  tree: CodeTree | undefined,
) => {
  const { navigation, surface } = useEditorHost();

  const stepTo = (direction: HistoryDirection) => ({
    direction,
    from: file ?? '',
    canOpen: (path: string) => Boolean(tree?.files.some((item) => item.path === path)),
  });

  const offers = (direction: HistoryDirection) =>
    Boolean(directory && file && canStepFile(directory, stepTo(direction)));

  const back = useSyncExternalStore(
    watchJumps,
    () => offers('back'),
    () => false,
  );

  const forward = useSyncExternalStore(
    watchJumps,
    () => offers('forward'),
    () => false,
  );

  const step = (direction: HistoryDirection) => {
    const target = directory && stepFile(directory, stepTo(direction));

    if (!target) return;

    const line = keepsPlace(directory, target) ? undefined : target.line;

    navigation.openFile(target.path, line, target.column);
  };

  useCommands([
    ...(back
      ? [
          {
            id: FILE_BACK,
            label: 'Back to the previous file',
            icon: ArrowLeft,
            palette: false as const,
            run: () => step('back'),
          },
        ]
      : []),
    ...(forward
      ? [
          {
            id: FILE_FORWARD,
            label: 'Forward to the next file',
            icon: ArrowRight,
            palette: false as const,
            run: () => step('forward'),
          },
        ]
      : []),
  ]);

  const history = surface?.history;

  useEffect(() => {
    if (directory) history?.(directory, { back, forward });
  }, [history, directory, back, forward]);
};
