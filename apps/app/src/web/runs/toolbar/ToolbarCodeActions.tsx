import { EditorIcon } from '@visor/editor/open-in/EditorIcon';
import { IconButton } from '@visor/ui/controls';
import { FolderCode, GitBranch, GitFork } from 'lucide-react';
import { type FC, use } from 'react';
import { MenuItem, Text } from 'react-aria-components';

import { RunPanelContext } from '@/web/runs/run-panel';

import type { ToolbarState } from './toolbar-state';

// The conversation's panel on its Git tabs, beside the transcript or as a sheet where there's no room.
const GitToggle = () => {
  const panel = use(RunPanelContext);

  return (
    <IconButton
      label="Git"
      aria-pressed={panel.open && panel.tab !== 'details'}
      onPress={() => panel.toggle('changes')}
    >
      <GitBranch size={18} />
    </IconButton>
  );
};

type DesktopCodeActionsProps = { toolbar: ToolbarState };

export const DesktopCodeActions: FC<DesktopCodeActionsProps> = ({ toolbar }) => {
  const { coding, folder, openCode } = toolbar;

  return (
    <div data-toolbar-action="code" className="run-toolbar-desktop run-toolbar-code">
      {coding && <GitToggle />}
      {folder && (
        <IconButton label="Browse code" onPress={() => openCode(folder)}>
          <FolderCode size={18} />
        </IconButton>
      )}
      {folder && toolbar.editor.native && (
        <IconButton
          label={toolbar.editor.label}
          isDisabled={toolbar.editor.pending}
          onPress={() => toolbar.editor.open({ folder })}
        >
          <EditorIcon editor={toolbar.editor.editor} size={18} />
        </IconButton>
      )}
    </div>
  );
};

type CodeMenuItemsProps = { toolbar: ToolbarState; visible: boolean };

export const CodeMenuItems: FC<CodeMenuItemsProps> = ({ toolbar, visible }) => {
  const { coding, folder, openCode } = toolbar;
  const panel = use(RunPanelContext);

  return (
    <>
      {coding && !visible && (
        <MenuItem id="git" textValue="Git" onAction={() => panel.toggle('changes')}>
          <GitBranch size={16} aria-hidden="true" />
          <Text slot="label">Git</Text>
        </MenuItem>
      )}
      {folder && !visible && (
        <MenuItem id="code" textValue="Browse code" onAction={() => openCode(folder)}>
          <FolderCode size={16} aria-hidden="true" />
          <Text slot="label">Browse code</Text>
        </MenuItem>
      )}
      {folder && !visible && toolbar.editor.native && (
        <MenuItem
          id="editor"
          textValue={toolbar.editor.label}
          isDisabled={toolbar.editor.pending}
          onAction={() => toolbar.editor.open({ folder })}
        >
          <EditorIcon editor={toolbar.editor.editor} />
          <Text slot="label">{toolbar.editor.label}</Text>
        </MenuItem>
      )}
      {coding && (
        <MenuItem id="fork" textValue="Fork to Pi" onAction={() => toolbar.setForkOpen(true)}>
          <GitFork size={16} aria-hidden="true" />
          <Text slot="label">Fork to Pi</Text>
        </MenuItem>
      )}
    </>
  );
};
