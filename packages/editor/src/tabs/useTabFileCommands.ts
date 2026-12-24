import { useQueryClient } from '@tanstack/react-query';
import { definition } from '@visor/shared/navigation/keybindings';
import { useCommands } from '@visor/ui/commands/registry';
import type { Command } from '@visor/ui/commands/registry';
import { ListX, RotateCcw, Save, SaveAll } from 'lucide-react';
import { useState } from 'react';
import { useStore } from 'zustand';

import { draftKey, isDraftDirty } from '../file-editor/drafts';
import { codeFileOptions, codeKeys, codeTreeOptions } from '../queries';
import { editorSettings } from '../settings/store';
import { CLOSE_ALL_TABS, REOPEN_TAB, SAVE_ALL, SAVE_ALL_AND_CLOSE } from '../tab-commands';
import { directoryTabs } from './code-tabs';
import { takeClosedTab } from './file-history';

const importSaveAll = () => import('./save-all');

const useReopenTab = (directory: string, onOpen: (path: string) => void) => {
  const client = useQueryClient();

  return async () => {
    const tree = await client
      .query({ ...codeTreeOptions(directory), staleTime: 0 })
      .catch(() => undefined);

    const listed = tree && !tree.truncated && new Set(tree.files.map(({ path }) => path));
    const { paths } = directoryTabs(directory);

    const path = takeClosedTab(
      directory,
      (closed) => !paths.includes(closed) && (!listed || listed.has(closed)),
    );

    if (path) onOpen(path);
  };
};

const useSaveAll = (directory: string, file: string | undefined) => {
  const client = useQueryClient();
  const [problem, setProblem] = useState<string>();

  const saveAll = async () => {
    const { saveAllFiles } = await importSaveAll();

    const failed = await saveAllFiles({
      folder: directory,
      file,
      paths: directoryTabs(directory).paths.filter((path) =>
        isDraftDirty(draftKey(directory, path)),
      ),
      onSaved: (saved) => {
        client.setQueryData(codeFileOptions(directory, saved.path).queryKey, saved);
        void client.invalidateQueries({ queryKey: codeTreeOptions(directory).queryKey });
      },
    });

    setProblem(failed);

    if (failed) void client.invalidateQueries({ queryKey: codeKeys.files(directory) });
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

export const useTabFileCommands = (options: TabFileCommands) => {
  const { folder: directory, file, hasTabs, onOpen, closeSaved, closeAll } = options;
  const editable = useStore(editorSettings, ({ inApp }) => inApp);
  const reopen = useReopenTab(directory, onOpen);
  const { saveAll, problem, clearProblem } = useSaveAll(directory, file);

  const saveAndClose = () => void saveAll().then(() => closeSaved(directoryTabs(directory).paths));

  useCommands([
    {
      id: REOPEN_TAB,
      leader: 'leader.reopen-tab' as const,
      label: definition('leader.reopen-tab').label,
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
