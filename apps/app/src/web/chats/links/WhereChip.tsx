import { useQuery } from '@tanstack/react-query';
import type { Worktree } from '@visor/shared/projects';
import type { Project } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { relativeTime } from '@visor/ui/display-time';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { Check, ChevronDown, Folder, FolderOpen, GitBranch, GitBranchPlus } from 'lucide-react';
import { type FC, useRef } from 'react';
import {
  Collection,
  Header,
  Menu,
  MenuItem,
  MenuSection,
  MenuTrigger,
  Separator,
  Text,
} from 'react-aria-components';

import { PullStatus } from '@/web/github/parts';
import { pullsOptions } from '@/web/github/queries';
import { JiraStatus } from '@/web/jira/JiraStatus';
import { useBoardIssuesOptions } from '@/web/jira/useBoardIssues';
import { worktreesOptions } from '@/web/repositories/worktrees';

import { ChooseFolder } from './ChooseFolder';
import { GlobalPlaces } from './GlobalPlaces';
import type { FolderChoice } from './useFolderChoice';
import { type Place, placeLabel, worktreePull } from './useNewChatLinks';
import '@/web/runs/assets/toolbar.css';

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

// The branch and when it was last used, then its ticket and pull request with where each stands.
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

// A project's folder, a new worktree from main, or one it already has.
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
      <MenuItem id="folder" textValue="In the folder">
        {({ isSelected }) => (
          <>
            <Folder size={16} aria-hidden="true" />
            <Text slot="label">In the folder</Text>
            <Selected isSelected={isSelected} />
          </>
        )}
      </MenuItem>
      <MenuItem id="worktree" textValue="New worktree">
        {({ isSelected }) => (
          <>
            <GitBranchPlus size={16} aria-hidden="true" />
            <Text slot="label">
              New worktree <span className="where-hint">from main</span>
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
  /** A folder typed or picked, which the chip and a phone's sheet share. */
  folder: FolderChoice;
};

const whereTitle = (project?: Project) => (project ? 'Where Visor edits' : 'Where Visor works');

const WherePopover: FC<WhereProps> = ({ project, place, onChange, folder }) => (
  <ResponsivePopover
    title={whereTitle(project)}
    className="run-actions-popover where-popover"
    placement="top start"
  >
    {project ? (
      <ProjectPlaces project={project} place={place} onChange={onChange} />
    ) : (
      <GlobalPlaces place={place} onChange={folder.change} onChoose={folder.open} />
    )}
  </ResponsivePopover>
);

type WhereChipProps = WhereProps & { isDisabled?: boolean };

/** The composer's first chip: where a new chat works, from a menu that opens upward. */
export const WhereChip: FC<WhereChipProps> = ({ isDisabled, ...where }) => {
  const { project, place, folder } = where;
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
        <ChooseFolder
          isOpen={folder.typing}
          onOpenChange={folder.setTyping}
          triggerRef={trigger}
          onChoose={folder.choose}
          error={folder.error}
        />
      )}
      {folder.error && !folder.typing && (
        <span className="where-error" role="alert">
          {folder.error}
        </span>
      )}
    </>
  );
};

type WhereSheetProps = WhereProps & { isOpen: boolean; onOpenChange: (open: boolean) => void };

/** The same places as a phone's sheet with no chip of its own, for a + menu to open. */
export const WhereSheet: FC<WhereSheetProps> = ({ isOpen, onOpenChange, ...where }) => (
  <MenuTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
    <WherePopover {...where} />
  </MenuTrigger>
);
