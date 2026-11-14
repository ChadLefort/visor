import { useQueryClient } from '@tanstack/react-query';
import { type Command, useCommands } from '@visor/ui/commands/registry';
import { ListX, RotateCcw, Save, SaveAll } from 'lucide-react';
import { useState } from 'react';
import { useStore } from 'zustand';

import { draftKey, isDraftDirty } from '../file-editor/drafts';
import { codeFileOptions, codeKeys, codeTreeOptions } from '../queries';
import { editorSettings } from '../settings/store';
import { CLOSE_ALL_TABS, REOPEN_TAB, SAVE_ALL, SAVE_ALL_AND_CLOSE } from '../tab-commands';
import { folderTabs } from './code-tabs';
import { takeClosedTab } from './file-history';

// The editor's code, which only something to save needs.
const importSaveAll = () => import('./save-all');

// The file may have gone since it closed, so this asks the server what's there now. A partial list
// can't say, and neither can a list that didn't arrive, so then the tab just opens and the file
// says itself what's wrong with it.
const useReopenTab = (folder: string, onOpen: (path: string) => void) => {
  const client = useQueryClient();

  return async () => {
    const tree = await client
      .fetchQuery({ ...codeTreeOptions(folder), staleTime: 0 })
      .catch(() => undefined);

    const listed = tree && !tree.truncated && new Set(tree.files.map(({ path }) => path));
    const { paths } = folderTabs(folder);

    const path = takeClosedTab(
      folder,
      (closed) => !paths.includes(closed) && (!listed || listed.has(closed)),
    );

    if (path) onOpen(path);
  };
};

const useSaveAll = (folder: string, file: string | undefined) => {
  const client = useQueryClient();
  const [problem, setProblem] = useState<string>();

  const saveAll = async () => {
    const { saveAllFiles } = await importSaveAll();

    const failed = await saveAllFiles({
      folder,
      file,
      paths: folderTabs(folder).paths.filter((path) => isDraftDirty(draftKey(folder, path))),
      onSaved: (saved) => {
        client.setQueryData(codeFileOptions(folder, saved.path).queryKey, saved);
        void client.invalidateQueries({ queryKey: codeTreeOptions(folder).queryKey });
      },
    });

    setProblem(failed);

    // What's cached is behind a file that changed on disk, so opening it offers the choice at once.
    if (failed) void client.invalidateQueries({ queryKey: codeKeys.files(folder) });
  };

  return { saveAll, problem, clearProblem: () => setProblem(undefined) };
};

type TabFileCommands = {
  folder: string;
  file: string | undefined;
  hasTabs: boolean;
  onOpen: (path: string) => void;
  closeSaved: (paths: string[]) => void;
  closeAll: () => void;
};

type SavingCommands = { saveAll: () => void; saveAndClose: () => void };

const savingCommands = ({ saveAll, saveAndClose }: SavingCommands): Command[] => [
  { id: SAVE_ALL, label: 'Save all', icon: SaveAll, run: saveAll },
  { id: SAVE_ALL_AND_CLOSE, label: 'Save all and close tabs', icon: Save, run: saveAndClose },
];

/** What goes across every tab, and bringing one back. Saving is only offered with editing on. */
export const useTabFileCommands = (options: TabFileCommands) => {
  const { folder, file, hasTabs, onOpen, closeSaved, closeAll } = options;
  const editable = useStore(editorSettings, ({ inApp }) => inApp);
  const reopen = useReopenTab(folder, onOpen);
  const { saveAll, problem, clearProblem } = useSaveAll(folder, file);

  // A file that didn't save keeps its tab and its dot.
  const saveAndClose = () => void saveAll().then(() => closeSaved(folderTabs(folder).paths));

  useCommands([
    {
      id: REOPEN_TAB,
      leader: 'leader.reopen-tab' as const,
      label: 'Reopen closed tab',
      icon: RotateCcw,
      keys: 'app.reopen-tab',
      run: () => void reopen(),
    },
    ...(hasTabs
      ? [{ id: CLOSE_ALL_TABS, label: 'Close all tabs', icon: ListX, run: closeAll }]
      : []),
    ...(hasTabs && editable ? savingCommands({ saveAll: () => void saveAll(), saveAndClose }) : []),
  ]);

  return { problem, clearProblem };
};
