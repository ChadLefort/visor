import { EditorIcon } from '@visor/editor/open-in/EditorIcon';
import { IconButton, ToggleIconButton } from '@visor/ui/controls/controls';
import { FolderCode, GitBranch, GitFork } from 'lucide-react';
import { use } from 'react';
import type { FC } from 'react';
import { MenuItem, Text } from 'react-aria-components';

import { RunPanelContext } from '~/web/runs/run-panel';

import type { ToolbarState } from './toolbar-state';

const GitToggle = () => {
  const panel = use(RunPanelContext);

  return (
    <ToggleIconButton
      label="Git"
      isSelected={panel.open && panel.tab !== 'details'}
      onChange={() => panel.toggle('changes')}
    >
      <GitBranch size={18} />
    </ToggleIconButton>
  );
};

type DesktopCodeActionsProps = { toolbar: ToolbarState };

export const DesktopCodeActions: FC<DesktopCodeActionsProps> = ({ toolbar }) => {
  const { coding, folder: directory, openCode } = toolbar;

  return (
    <div data-toolbar-action="code" className="run-toolbar-desktop run-toolbar-code">
      {coding && <GitToggle />}
      {directory && (
        <IconButton label="Browse code" onPress={() => openCode(directory)}>
          <FolderCode size={18} />
        </IconButton>
      )}
      {directory && toolbar.offersEditor && (
        <IconButton
          label={toolbar.editor.label}
          isDisabled={toolbar.editor.pending}
          onPress={() => toolbar.editor.open({ folder: directory })}
        >
          <EditorIcon editor={toolbar.editor.editor} size={18} />
        </IconButton>
      )}
    </div>
  );
};

type CodeMenuItemsProps = { toolbar: ToolbarState; visible: boolean };

export const CodeMenuItems: FC<CodeMenuItemsProps> = ({ toolbar, visible }) => {
  const { coding, folder: directory, openCode } = toolbar;
  const panel = use(RunPanelContext);

  return (
    <>
      {coding && !visible && (
        <MenuItem id="git" textValue="Git" onAction={() => panel.toggle('changes')}>
          <GitBranch size={16} aria-hidden="true" />
          <Text slot="label">Git</Text>
        </MenuItem>
      )}
      {directory && !visible && (
        <MenuItem id="code" textValue="Browse code" onAction={() => openCode(directory)}>
          <FolderCode size={16} aria-hidden="true" />
          <Text slot="label">Browse code</Text>
        </MenuItem>
      )}
      {directory && !visible && toolbar.offersEditor && (
        <MenuItem
          id="editor"
          textValue={toolbar.editor.label}
          isDisabled={toolbar.editor.pending}
          onAction={() => toolbar.editor.open({ folder: directory })}
        >
          <EditorIcon editor={toolbar.editor.editor} />
          <Text slot="label">{toolbar.editor.label}</Text>
        </MenuItem>
      )}
      {toolbar.canFork && (
        <MenuItem id="fork" textValue="Fork to Pi" onAction={() => toolbar.openDialog('fork')}>
          <GitFork size={16} aria-hidden="true" />
          <Text slot="label">Fork to Pi</Text>
        </MenuItem>
      )}
    </>
  );
};
