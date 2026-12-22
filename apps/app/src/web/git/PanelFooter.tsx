import type { GitAction, GitStatus } from '@visor/shared/git/git';
import { panelActions } from '@visor/shared/git/panel-actions';
import { IconButton } from '@visor/ui/controls/controls';
import { ArrowDown, ArrowUp, Ellipsis, GitPullRequestArrow, Undo2 } from 'lucide-react';
import type { FC } from 'react';
import { Menu, MenuItem, MenuTrigger, Popover, Separator, Text } from 'react-aria-components';

type GitMenuProps = {
  status: GitStatus;
  run: (action: GitAction) => Promise<unknown>;
};

export const GitMenu: FC<GitMenuProps> = ({ status, run }) => {
  const { pull, push, rebase, discard } = panelActions(status);

  return (
    <MenuTrigger>
      <IconButton label="More Git actions">
        <Ellipsis size={16} />
      </IconButton>
      <Popover className="popover" placement="bottom end">
        <Menu aria-label="Git actions" className="menu">
          <MenuItem
            id="pull"
            textValue="Pull"
            isDisabled={!pull}
            onAction={() => pull && void run(pull)}
          >
            <ArrowDown size={16} aria-hidden="true" />
            <Text slot="label">Pull</Text>
          </MenuItem>
          <MenuItem
            id="push"
            textValue="Push"
            isDisabled={!push}
            onAction={() => push && void run(push)}
          >
            <ArrowUp size={16} aria-hidden="true" />
            <Text slot="label">Push</Text>
          </MenuItem>
          {rebase && (
            <MenuItem
              id="rebase"
              textValue={rebase.label}
              isDisabled={!rebase.action}
              onAction={() => rebase.action && void run(rebase.action)}
            >
              <GitPullRequestArrow size={16} aria-hidden="true" />
              <Text slot="label">{rebase.label}</Text>
            </MenuItem>
          )}
          <Separator />
          <MenuItem
            id="discard"
            textValue="Discard all changes"
            isDisabled={!discard}
            data-tone="danger"
            onAction={() => discard && void run(discard)}
          >
            <Undo2 size={16} aria-hidden="true" />
            <Text slot="label">Discard all changes</Text>
          </MenuItem>
        </Menu>
      </Popover>
    </MenuTrigger>
  );
};
