import { EditorIcon } from '@visor/editor/open-in/EditorIcon';
import type { Ticket } from '@visor/shared/types';
import { IconButton } from '@visor/ui/controls';
import { FileDiff, FolderCode, GitFork } from 'lucide-react';
import type { FC } from 'react';
import { MenuItem, Text } from 'react-aria-components';

import { DiffDialog } from '@/web/diff/DiffDialog';

import type { ToolbarState } from './toolbar-state';

type DesktopCodeActionsProps = { ticket: Ticket; toolbar: ToolbarState };

export const DesktopCodeActions: FC<DesktopCodeActionsProps> = ({ ticket, toolbar }) => {
  const { coding, folder, openCode } = toolbar;

  return (
    <div data-toolbar-action="code" className="run-toolbar-desktop run-toolbar-code">
      {coding && (
        <DiffDialog
          ticketKey={ticket.key}
          isOpen={toolbar.diffOpen}
          onOpenChange={toolbar.setDiffOpen}
        />
      )}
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

  return (
    <>
      {coding && !visible && (
        <MenuItem id="diff" textValue="View diff" onAction={() => toolbar.setDiffOpen(true)}>
          <FileDiff size={16} aria-hidden="true" />
          <Text slot="label">View diff</Text>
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
