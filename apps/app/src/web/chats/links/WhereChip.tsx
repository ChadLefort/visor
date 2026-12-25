import { useQuery } from '@tanstack/react-query';
import { placeLabel, worktreePull } from '@visor/shared/chats/chat-place';
import type { Place } from '@visor/shared/chats/chat-place';
import type { Project } from '@visor/shared/projects/projects';
import type { Worktree } from '@visor/shared/projects/repositories';
import { relativeTime } from '@visor/ui/display-time';
import { ResponsivePopover } from '@visor/ui/responsive/ResponsivePopover';
import { Check, ChevronDown, Folder, FolderOpen, GitBranch, GitBranchPlus } from 'lucide-react';
import { useRef } from 'react';
import type { FC } from 'react';
import {
  Button,
  Collection,
  Header,
  Menu,
  MenuItem,
  MenuSection,
  MenuTrigger,
  Separator,
  Text,
} from 'react-aria-components';

import { PullStatus } from '~/web/github/parts';
import { pullsOptions } from '~/web/github/queries';
import { JiraStatus } from '~/web/jira/JiraStatus';
import { useBoardIssuesOptions } from '~/web/jira/useBoardIssues';
import { worktreesOptions } from '~/web/repositories/worktrees';

import { ChooseDirectory } from './ChooseDirectory';
import { GlobalPlaces } from './GlobalPlaces';
import type { DirectoryChoice } from './useDirectoryChoice';
import '~/web/runs/assets/toolbar.css';

const PLACE_ICONS = {
  folder: Folder,
  worktree: GitBranchPlus,
  existing: GitBranch,
  chosen: FolderOpen,
} as const;

const placeKey = (place: Place) => {
  if (place.kind === 'existing') return `existing:${place.worktree.path}`;

  return place.kind === 'chosen' ? `chosen:${place.path}` : place.kind;
};

const Selected: FC<{ isSelected: boolean }> = ({ isSelected }) =>
  isSelected ? <Check size={16} className="where-check" aria-hidden="true" /> : null;

type WorktreeRowProps = { worktree: Worktree; project: Project };

const WorktreeRow: FC<WorktreeRowProps> = ({ worktree, project }) => {
  const board = useQuery(useBoardIssuesOptions()).data;
  const pulls = useQuery(pullsOptions);
  const issue = board?.find(({ key }) => key === worktree.ticket);
  const pull = worktreePull(pulls.data?.authored ?? [], project.path, worktree.branch);

  return (
    <>
      <GitBranch size={16} aria-hidden="true" />
      <Text slot="label" className="where-worktree">
        <span className="mono">{worktree.branch}</span>
        {worktree.usedAt && <span className="where-used">{relativeTime(worktree.usedAt)}</span>}
      </Text>
      <Text slot="description" className="where-worktree-links">
        {worktree.ticket && (
          <span>
            {worktree.ticket}
            {issue && (
              <>
                {' · '}
                <JiraStatus status={issue.status} category={issue.statusCategory} inline />
              </>
            )}
          </span>
        )}
        {pull && (
          <span>
            #{pull.number} · <PullStatus pull={pull} />
          </span>
        )}
        {!pull && pulls.isSuccess && <span>No pull request</span>}
      </Text>
    </>
  );
};

type PlaceMenuProps = { project?: Project; place: Place; onChange: (place: Place) => void };

const ProjectPlaces: FC<PlaceMenuProps & { project: Project }> = ({ project, place, onChange }) => {
  const worktrees = useQuery(worktreesOptions(project.path)).data ?? [];

  return (
    <Menu
      className="run-actions-menu where-menu"
      aria-label="Where Visor edits"
      selectionMode="single"
      selectedKeys={[placeKey(place)]}
      onAction={(key) => {
        const id = String(key);
        const worktree = worktrees.find(({ path }) => `existing:${path}` === id);

        if (worktree) onChange({ kind: 'existing', worktree });
        else onChange({ kind: id === 'worktree' ? 'worktree' : 'folder' });
      }}
    >
      <MenuItem id="folder" textValue="In the directory">
        {({ isSelected }) => (
          <>
            <Folder size={16} aria-hidden="true" />
            <Text slot="label">In the directory</Text>
            <Selected isSelected={isSelected} />
          </>
        )}
      </MenuItem>
      <MenuItem id="worktree" textValue="New worktree">
        {({ isSelected }) => (
          <>
            <GitBranchPlus size={16} aria-hidden="true" />
            <Text slot="label">
              New worktree <span className="where-hint">from the default branch</span>
            </Text>
            <Selected isSelected={isSelected} />
          </>
        )}
      </MenuItem>
      {worktrees.length > 0 && <Separator />}
      {worktrees.length > 0 && (
        <MenuSection>
          <Header>Existing worktrees</Header>
          <Collection items={worktrees.map((worktree) => ({ id: worktree.path, worktree }))}>
            {({ worktree }) => (
              <MenuItem
                id={`existing:${worktree.path}`}
                textValue={worktree.branch}
                className="where-worktree-item"
              >
                <WorktreeRow worktree={worktree} project={project} />
              </MenuItem>
            )}
          </Collection>
        </MenuSection>
      )}
    </Menu>
  );
};

type WhereProps = PlaceMenuProps & {
  directory: DirectoryChoice;
};

const whereTitle = (project?: Project) => (project ? 'Where Visor edits' : 'Where Visor works');

const WherePopover: FC<WhereProps> = ({ project, place, onChange, directory }) => (
  <ResponsivePopover
    title={whereTitle(project)}
    className="run-actions-popover where-popover"
    placement="top start"
  >
    {project ? (
      <ProjectPlaces project={project} place={place} onChange={onChange} />
    ) : (
      <GlobalPlaces place={place} onChange={directory.change} onChoose={directory.open} />
    )}
  </ResponsivePopover>
);

type WhereChipProps = WhereProps & { isDisabled?: boolean };

export const WhereChip: FC<WhereChipProps> = ({ isDisabled, ...where }) => {
  const { project, place, directory } = where;
  const trigger = useRef<HTMLButtonElement>(null);
  const label = placeLabel(place, project);
  const Icon = PLACE_ICONS[place.kind];

  return (
    <>
      <MenuTrigger>
        <Button
          ref={trigger}
          className="filter-chip where-chip"
          aria-label={`${whereTitle(project)}: ${label}`}
          isDisabled={isDisabled}
        >
          <Icon size={15} aria-hidden="true" />
          <span className={place.kind === 'existing' ? 'mono' : undefined}>{label}</span>
          <ChevronDown size={14} className="where-chevron" aria-hidden="true" />
        </Button>
        <WherePopover {...where} />
      </MenuTrigger>
      {!project && (
        <ChooseDirectory
          isOpen={directory.typing}
          onOpenChange={directory.setTyping}
          triggerRef={trigger}
          onChoose={directory.choose}
          error={directory.error}
        />
      )}
      {directory.error && !directory.typing && (
        <span className="where-error" role="alert">
          {directory.error}
        </span>
      )}
    </>
  );
};

type WhereSheetProps = WhereProps & { isOpen: boolean; onOpenChange: (open: boolean) => void };

export const WhereSheet: FC<WhereSheetProps> = ({ isOpen, onOpenChange, ...where }) => (
  <MenuTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
    <WherePopover {...where} />
  </MenuTrigger>
);
