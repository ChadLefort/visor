import { Link } from '@tanstack/react-router';
import type { CouncilFiles } from '@visor/shared/council-files';
import type { InstructionsFile } from '@visor/shared/instructions';
import type { SubagentFile } from '@visor/shared/subagent-files';
import type { Project } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { FileText, Plus } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import { AgentGlyph } from '@/web/runs/agents/agent-identity';

import { CouncilGlyph } from './CouncilEditor';
import {
  COUNCIL_FOLDER_LABELS,
  councilFileId,
  draftKey,
  FOLDER_LABELS,
  subagentFileId,
} from './data';
import type { DefinitionFile } from './kinds';

type FileLinkProps = {
  project?: string;
  file: string;
  current: boolean;
  children: ReactNode;
};

const FileLink: FC<FileLinkProps> = ({ project, file, current, children }) => (
  <li>
    <Link
      to="/settings/$section"
      params={{ section: 'instructions' }}
      search={{ project, file }}
      activeOptions={{ exact: true, includeSearch: true, explicitUndefined: true }}
      className="instructions-row"
      aria-current={current ? 'page' : undefined}
      {...{ [VIM.item]: true }}
    >
      {children}
    </Link>
  </li>
);

const INSTRUCTIONS_NOTES: Record<InstructionsFile['name'], string> = {
  'AGENTS.md': 'Goes first',
};

/** A subagent's or a council's row: its file, how it looks, and where it lives. */
type DefinitionRowData = {
  id: string;
  file: DefinitionFile;
  glyph: ReactNode;
  color?: string;
  note: string;
  /** Turned off in its front matter. */
  off?: boolean;
};

const badgeOf = ({ file, off }: DefinitionRowData, unsaved: boolean) => {
  if (unsaved) return 'Unsaved';

  if (file.error) return 'Has a mistake';

  if (file.replaced) return 'Replaced';

  if (off) return 'Off';

  return file.replaces ? 'Replaces' : undefined;
};

type DefinitionRowProps = {
  row: DefinitionRowData;
  project?: string;
  current: boolean;
  unsaved: boolean;
};

const DefinitionRow: FC<DefinitionRowProps> = ({ row, project, current, unsaved }) => {
  const badge = badgeOf(row, unsaved);

  return (
    <FileLink project={project} file={row.id} current={current}>
      <span
        className="instructions-row-name agent-identity"
        data-color={row.color}
        data-replaced={row.file.replaced}
      >
        {row.glyph}
        {row.file.name}
      </span>
      <span className="instructions-row-note">{row.note}</span>
      {badge && <span className={row.file.error ? 'badge badge-danger' : 'badge'}>{badge}</span>}
    </FileLink>
  );
};

const subagentRow = (file: SubagentFile): DefinitionRowData => ({
  id: subagentFileId(file),
  file,
  glyph: <AgentGlyph agent={{ icon: file.look?.icon }} />,
  color: file.look?.color,
  note: FOLDER_LABELS[file.scope][file.folder],
  off: Boolean(file.look && !file.look.enabled),
});

const councilRow = (file: CouncilFiles['files'][number]): DefinitionRowData => ({
  id: councilFileId(file),
  file,
  glyph: <CouncilGlyph />,
  note: COUNCIL_FOLDER_LABELS[file.scope][file.folder],
});

type DefinitionGroupProps = {
  project?: Project;
  /** Its heading, which a settings search finds by this id. */
  title: string;
  settingId: string;
  rows: DefinitionRowData[];
  current: string;
  /** Files with unsaved text, by draft key. */
  unsaved: ReadonlySet<string>;
  onNew: () => void;
  /** Under the heading, before the files. */
  before?: ReactNode;
  /** After this scope's own files. */
  after?: ReactNode;
};

// A scope's own files, then under a project the ones every project gets, which open where they live.
const DefinitionGroup: FC<DefinitionGroupProps> = ({
  project,
  title,
  settingId,
  rows,
  current,
  unsaved,
  onNew,
  before,
  after,
}) => {
  const scope = project ? 'project' : 'global';
  const own = rows.filter((row) => row.file.scope === scope);
  const inherited = rows.filter((row) => row.file.scope !== scope);
  const dirty = (path: string | undefined, id: string) => unsaved.has(draftKey(path, id));

  return (
    <>
      <div className="instructions-list-head" data-setting-id={settingId}>
        <h3>{project ? `${title} in ${project.name}` : title}</h3>
        <Button
          className="button button-quiet instructions-new"
          onPress={onNew}
          {...{ [VIM.stop]: true }}
        >
          <Plus size={16} aria-hidden="true" />
          New
        </Button>
      </div>
      {before}
      {own.length ? (
        <ul {...{ [VIM.list]: true }}>
          {own.map((row) => (
            <DefinitionRow
              key={row.id}
              row={row}
              project={project?.path}
              current={current === row.id}
              unsaved={dirty(project?.path, row.id)}
            />
          ))}
        </ul>
      ) : (
        <p className="instructions-list-empty">{project ? 'None of its own yet.' : 'None yet.'}</p>
      )}
      {after}
      {inherited.length > 0 && (
        <>
          <h3>From all projects</h3>
          <ul {...{ [VIM.list]: true }}>
            {inherited.map((row) => (
              <DefinitionRow
                key={row.id}
                row={row}
                current={false}
                unsaved={dirty(undefined, row.id)}
              />
            ))}
          </ul>
        </>
      )}
    </>
  );
};

type FileListProps = {
  project?: Project;
  instructions: InstructionsFile[];
  subagents: SubagentFile[];
  councils: CouncilFiles;
  /** The open file, by its search param. */
  current: string;
  /** Files with unsaved text, by draft key. */
  unsaved: ReadonlySet<string>;
  onNew: (kind: 'subagent' | 'council') => void;
  /** Where the subagents every project gets are read from, under their heading. */
  folder?: ReactNode;
};

/** What this scope holds: its instructions files, then its subagents and councils. */
export const FileList: FC<FileListProps> = ({
  project,
  instructions,
  subagents,
  councils,
  current,
  unsaved,
  onNew,
  folder,
}) => (
  <nav className="instructions-list" aria-label="Files">
    <h3>Instructions</h3>
    <ul {...{ [VIM.list]: true }}>
      {instructions.map((file) => (
        <FileLink
          key={file.name}
          project={project?.path}
          file={file.name}
          current={current === file.name}
        >
          <span className="instructions-row-name">
            <FileText size={16} aria-hidden="true" />
            {file.name}
          </span>
          <span className="instructions-row-note">
            {project ? "At the project's root" : INSTRUCTIONS_NOTES[file.name]}
          </span>
          {unsaved.has(draftKey(project?.path, file.name)) && (
            <span className="badge">Unsaved</span>
          )}
        </FileLink>
      ))}
    </ul>
    <DefinitionGroup
      project={project}
      title="Subagents"
      settingId="instructions.subagents"
      rows={subagents.map(subagentRow)}
      current={current}
      unsaved={unsaved}
      onNew={() => onNew('subagent')}
      before={folder}
    />
    <DefinitionGroup
      project={project}
      title="Councils"
      settingId="instructions.councils"
      rows={councils.files.map(councilRow)}
      current={current}
      unsaved={unsaved}
      onNew={() => onNew('council')}
      after={councils.limits.map((limit) => (
        <p key={limit.path} className="instructions-list-empty">
          {limit.problem}
        </p>
      ))}
    />
  </nav>
);
