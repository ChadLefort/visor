import { Link } from '@tanstack/react-router';
import type { InstructionsFile } from '@visor/shared/instructions';
import type { SubagentFile } from '@visor/shared/subagent-files';
import type { Project } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { FileText, Plus } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import { AgentGlyph } from '@/web/runs/agents/agent-identity';

import { draftKey, FOLDER_LABELS, subagentFileId } from './data';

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

const subagentBadge = (file: SubagentFile, unsaved: boolean) => {
  if (unsaved) return 'Unsaved';

  if (file.error) return 'Has a mistake';

  if (file.replaced) return 'Replaced';

  if (file.look && !file.look.enabled) return 'Off';

  return file.replaces ? 'Replaces' : undefined;
};

type SubagentRowProps = {
  file: SubagentFile;
  project?: string;
  current: boolean;
  unsaved: boolean;
};

const SubagentRow: FC<SubagentRowProps> = ({ file, project, current, unsaved }) => {
  const badge = subagentBadge(file, unsaved);

  return (
    <FileLink project={project} file={subagentFileId(file)} current={current}>
      <span
        className="instructions-row-name agent-identity"
        data-color={file.look?.color}
        data-replaced={file.replaced}
      >
        <AgentGlyph agent={{ icon: file.look?.icon }} />
        {file.name}
      </span>
      <span className="instructions-row-note">{FOLDER_LABELS[file.scope][file.folder]}</span>
      {badge && <span className={file.error ? 'badge badge-danger' : 'badge'}>{badge}</span>}
    </FileLink>
  );
};

type FileListProps = {
  project?: Project;
  instructions: InstructionsFile[];
  subagents: SubagentFile[];
  /** The open file, by its search param. */
  current: string;
  /** Files with unsaved text, by draft key. */
  unsaved: ReadonlySet<string>;
  onNew: () => void;
  /** Where the subagents every project gets are read from, under their heading. */
  folder?: ReactNode;
};

/**
 * What this scope holds: its instructions files, its own subagents, and under a project the ones
 * every project gets, which open where they live.
 */
export const FileList: FC<FileListProps> = ({
  project,
  instructions,
  subagents,
  current,
  unsaved,
  onNew,
  folder,
}) => {
  const scope = project ? 'project' : 'global';
  const own = subagents.filter((file) => file.scope === scope);
  const inherited = subagents.filter((file) => file.scope !== scope);
  const dirty = (path: string | undefined, file: string) => unsaved.has(draftKey(path, file));

  return (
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
            {dirty(project?.path, file.name) && <span className="badge">Unsaved</span>}
          </FileLink>
        ))}
      </ul>
      <div className="instructions-list-head" data-setting-id="instructions.subagents">
        <h3>{project ? `Subagents in ${project.name}` : 'Subagents'}</h3>
        <Button
          className="button button-quiet instructions-new"
          onPress={onNew}
          {...{ [VIM.stop]: true }}
        >
          <Plus size={16} aria-hidden="true" />
          New
        </Button>
      </div>
      {folder}
      {own.length ? (
        <ul {...{ [VIM.list]: true }}>
          {own.map((file) => (
            <SubagentRow
              key={subagentFileId(file)}
              file={file}
              project={project?.path}
              current={current === subagentFileId(file)}
              unsaved={dirty(project?.path, subagentFileId(file))}
            />
          ))}
        </ul>
      ) : (
        <p className="instructions-list-empty">{project ? 'None of its own yet.' : 'None yet.'}</p>
      )}
      {inherited.length > 0 && (
        <>
          <h3>From all projects</h3>
          <ul {...{ [VIM.list]: true }}>
            {inherited.map((file) => (
              <SubagentRow
                key={subagentFileId(file)}
                file={file}
                current={false}
                unsaved={dirty(undefined, subagentFileId(file))}
              />
            ))}
          </ul>
        </>
      )}
    </nav>
  );
};
