import type { GitAction, GitStatus } from '@visor/shared/git/git';
import { IconButton } from '@visor/ui/controls/controls';
import { ArrowDown, ArrowUp, Ellipsis, GitPullRequestArrow, Undo2 } from 'lucide-react';
import type { FC } from 'react';
import { Menu, MenuItem, MenuTrigger, Popover, Separator, Text } from 'react-aria-components';

import { branchRemote } from './remotes';

type GitMenuProps = {
  status: GitStatus;
  run: (action: GitAction) => Promise<unknown>;
};

export const GitMenu: FC<GitMenuProps> = ({ status, run }) => {
  const { branch, upstream, defaultBranch } = status;
  const remote = branchRemote(status);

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
            isDisabled={!upstream}
            onAction={() => void run({ kind: 'pull' })}
          >
            <ArrowDown size={16} aria-hidden="true" />
            <Text slot="label">Pull</Text>
          </MenuItem>
          <MenuItem
            id="push"
            textValue="Push"
            isDisabled={!branch || !remote}
            onAction={() =>
              branch && remote && void run({ kind: 'push', branch, remote, force: false })
            }
          >
            <ArrowUp size={16} aria-hidden="true" />
            <Text slot="label">Push</Text>
          </MenuItem>
          {defaultBranch && branch !== defaultBranch && (
            <MenuItem
              id="rebase"
              textValue={`Rebase onto ${defaultBranch}`}
              isDisabled={status.main?.behind === 0}
              onAction={() => void run({ kind: 'rebase', onto: defaultBranch })}
            >
              <GitPullRequestArrow size={16} aria-hidden="true" />
              <Text slot="label">Rebase onto {defaultBranch}</Text>
            </MenuItem>
          )}
          <Separator />
          <MenuItem
            id="discard"
            textValue="Discard all changes"
            isDisabled={!status.unstaged.length}
            data-tone="danger"
            onAction={() =>
              void run({
                kind: 'discard',
                selection: { paths: status.unstaged.map(({ path }) => path) },
              })
            }
          >
            <Undo2 size={16} aria-hidden="true" />
            <Text slot="label">Discard all changes</Text>
          </MenuItem>
        </Menu>
      </Popover>
    </MenuTrigger>
  );
};
