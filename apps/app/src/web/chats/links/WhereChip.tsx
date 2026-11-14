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
import { repositoryName } from '@/web/repositories/RepositoryPicker';
import { worktreesOptions } from '@/web/repositories/worktrees';

import { ChooseFolder } from './ChooseFolder';
import { GlobalPlaces } from './GlobalPlaces';
import { useFolderChoice } from './useFolderChoice';
import { type Place, worktreePull } from './useNewChatLinks';
import '@/web/runs/assets/toolbar.css';

const placeLabel = (place: Place, project?: Project) => {
  switch (place.kind) {
    case 'existing':
      return place.worktree.branch;
    case 'chosen':
      return repositoryName(place.path);
    case 'worktree':
      return 'New worktree';
    default:
      return project ? 'In the folder' : 'No folder';
  }
};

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

type WhereChipProps = {
  project?: Project;
  place: Place;
  onChange: (place: Place) => void;
  isDisabled?: boolean;
};

/** The composer's first chip: where a new chat works, from a menu that opens upward. */
export const WhereChip: FC<WhereChipProps> = ({ project, place, onChange, isDisabled }) => {
  const trigger = useRef<HTMLButtonElement>(null);
  const folder = useFolderChoice(onChange);
  const title = project ? 'Where Visor edits' : 'Where Visor works';
  const label = placeLabel(place, project);
  const Icon = PLACE_ICONS[place.kind];

  return (
    <>
      <MenuTrigger>
        <Button
          ref={trigger}
          className="filter-chip where-chip"
          aria-label={`${title}: ${label}`}
          isDisabled={isDisabled}
        >
          <Icon size={15} aria-hidden="true" />
          <span className={place.kind === 'existing' ? 'mono' : undefined}>{label}</span>
          <ChevronDown size={14} className="where-chevron" aria-hidden="true" />
        </Button>
        <ResponsivePopover
          title={title}
          className="run-actions-popover where-popover"
          placement="top start"
        >
          {project ? (
            <ProjectPlaces project={project} place={place} onChange={onChange} />
          ) : (
            <GlobalPlaces place={place} onChange={folder.change} onChoose={folder.open} />
          )}
        </ResponsivePopover>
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
