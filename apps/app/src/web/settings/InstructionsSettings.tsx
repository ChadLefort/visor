import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import type { InstructionsFile } from '@visor/shared/instructions';
import type { SubagentFile, SubagentFiles } from '@visor/shared/subagent-files';
import type { Project } from '@visor/shared/types';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { type FC, useEffect, useState } from 'react';

import { useDashboardPart } from '@/web/data/dashboard';
import { PageTabs } from '@/web/panels/PageTabs';

import { usePageHold } from './draft-context';
import {
  draftKey,
  draftProject,
  instructionsOptions,
  subagentFileId,
  subagentFilesOptions,
} from './instructions/data';
import { FileEditor } from './instructions/FileEditor';
import { FileList } from './instructions/FileList';
import { NewSubagent } from './instructions/SubagentDialogs';
import { SubagentEditor } from './instructions/SubagentEditor';
import { InstructionsSkeleton } from './InstructionsSkeleton';
import { useRememberCounts } from './remembered-counts';
import './assets/instructions.css';

// Unsaved text by file, kept while the page is open, so a look at another file or project loses
// nothing and any of them holds the page.
const useDrafts = () => {
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const hold = usePageHold(true);

  // Any file's unsaved text holds the page.
  useEffect(() => hold(Object.keys(drafts).length > 0), [hold, drafts]);

  const set = (key: string, text: string | undefined) =>
    setDrafts((previous) => {
      const rest = Object.entries(previous).filter(([kept]) => kept !== key);

      return Object.fromEntries(text === undefined ? rest : [...rest, [key, text]]);
    });

  // A save that ends after more typing leaves the newer text unsaved.
  const saved = (key: string, text: string) =>
    setDrafts((previous) => {
      if (previous[key] !== text) return previous;

      return Object.fromEntries(Object.entries(previous).filter(([kept]) => kept !== key));
    });

  return { drafts, set, saved };
};

// The files with a save on its way, kept here since the editor that started one may be gone.
const useSaving = () => {
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());

  const mark = (key: string, on: boolean) =>
    setSaving((previous) => {
      if (previous.has(key) === on) return previous;

      const next = new Set(previous);

      if (on) next.add(key);
      else next.delete(key);

      return next;
    });

  return { saving, mark };
};

// Only the link to exactly this page is the router's active one; each names its own state.
const ACTIVE = { exact: true, includeSearch: true, explicitUndefined: true };

// A tab holding an unsaved edit says so, since its files aren't in the list while another shows.
const Unsaved: FC<{ shown: boolean }> = ({ shown }) =>
  shown && <span className="instructions-unsaved" role="img" aria-label="Unsaved edits" />;

type ScopeTabsProps = {
  projects: readonly Project[];
  project?: Project;
  /** The projects holding unsaved text, by path, with '' for every project's files. */
  unsaved: ReadonlySet<string>;
};

const ScopeTabs: FC<ScopeTabsProps> = ({ projects, project, unsaved }) => (
  <PageTabs label="Projects" current={project?.path ?? ''}>
    <Link
      to="/settings/$section"
      params={{ section: 'instructions' }}
      search={{}}
      activeOptions={ACTIVE}
      className="segment"
      aria-current={project ? undefined : 'page'}
    >
      All projects
      <Unsaved shown={unsaved.has('')} />
    </Link>
    {projects.map((it) => (
      <Link
        key={it.path}
        to="/settings/$section"
        params={{ section: 'instructions' }}
        search={{ project: it.path }}
        activeOptions={ACTIVE}
        className="segment"
        aria-current={it.path === project?.path ? 'page' : undefined}
      >
        {it.name}
        <Unsaved shown={unsaved.has(it.path)} />
      </Link>
    ))}
  </PageTabs>
);

// The scope the page's `project` names, once the projects are known, and its files.
const useScope = () => {
  const path = useSearch({ strict: false, select: (search) => search.project });
  const projects = useDashboardPart((dashboard) => dashboard.projects);
  const project = projects.data?.find((it) => it.path === path);
  // A named project waits for the list, so every project's files aren't read in its place.
  const known = !path || !projects.isPending;
  const instructions = useQuery({ ...instructionsOptions(project?.path), enabled: known });
  const subagents = useQuery({ ...subagentFilesOptions(project?.path), enabled: known });

  return { projects: projects.data ?? [], project, instructions, subagents };
};

type FilesProps = {
  project?: Project;
  instructions: InstructionsFile[];
  subagents: SubagentFiles;
  drafts: Readonly<Record<string, string>>;
  onDraft: (key: string, text: string | undefined) => void;
  onSaved: (key: string, text: string) => void;
  saving: ReadonlySet<string>;
  onSaving: (key: string, on: boolean) => void;
};

// The list beside the file the page's `file` names, or the first instructions file without one.
const Files: FC<FilesProps> = ({
  project,
  instructions,
  subagents,
  drafts,
  onDraft,
  onSaved,
  saving,
  onSaving,
}) => {
  const fileId = useSearch({ strict: false, select: (search) => search.file });
  const navigate = useNavigate();
  const [adding, setAdding] = useState(false);
  const scope = project ? 'project' : 'global';

  const subagent = subagents.files.find(
    (it) => it.scope === scope && subagentFileId(it) === fileId,
  );

  const file = instructions.find((it) => it.name === fileId) ?? instructions[0];
  const current = subagent ? subagentFileId(subagent) : (file?.name ?? '');
  const key = draftKey(project?.path, current);

  const open = (next?: SubagentFile) =>
    void navigate({
      to: '/settings/$section',
      params: { section: 'instructions' },
      search: { project: project?.path, file: next && subagentFileId(next) },
      replace: true,
    });

  return (
    <div className="instructions-panes" data-setting-id="instructions.files">
      <FileList
        project={project}
        instructions={instructions}
        subagents={subagents.files}
        current={current}
        unsaved={new Set(Object.keys(drafts))}
        onNew={() => setAdding(true)}
      />
      {subagent && (
        <SubagentEditor
          key={key}
          file={subagent}
          project={project}
          draft={drafts[key]}
          onDraft={(text) => onDraft(key, text)}
          onSaved={(text) => onSaved(key, text)}
          pending={saving.has(key)}
          onSaving={(on) => onSaving(key, on)}
          onMoved={open}
        />
      )}
      {!subagent && file && (
        <FileEditor
          key={key}
          file={file}
          project={project}
          draft={drafts[key]}
          onDraft={(text) => onDraft(key, text)}
          onSaved={(text) => onSaved(key, text)}
        />
      )}
      {adding && (
        <NewSubagent
          project={project?.path}
          folder={
            subagents.folders.find((it) => it.scope === scope && it.folder === 'visor')?.path ?? ''
          }
          onClose={() => setAdding(false)}
          onCreated={(created) => {
            setAdding(false);
            open(created);
          }}
        />
      )}
    </div>
  );
};

/**
 * The owner's instructions files and subagent definitions, for every project or for one: what's
 * there on the left, and the open file in the Markdown editor on the right.
 */
export const InstructionsSettings: FC = () => {
  const { projects, project, instructions, subagents } = useScope();
  const { drafts, set, saved } = useDrafts();
  const { saving, mark } = useSaving();
  const error = instructions.error ?? subagents.error;

  useRememberCounts(
    instructions.data &&
      subagents.data && {
        'instructions:files': instructions.data.length,
        'instructions:subagents': subagents.data.files.length,
        ...Object.fromEntries(
          instructions.data.map((file) => [
            `instructions:${file.name}:missing`,
            Number(file.state === 'missing'),
          ]),
        ),
      },
  );

  const notice = error && (
    <ErrorNotice
      retry={() => {
        void instructions.refetch();
        void subagents.refetch();
      }}
    >
      {errorText(error)}
    </ErrorNotice>
  );

  return (
    <>
      {notice}
      <ScopeTabs
        projects={projects}
        project={project}
        unsaved={new Set(Object.keys(drafts).map(draftProject))}
      />
      {/* A failed background refetch keeps the editor and its unsaved text. */}
      {instructions.data && subagents.data ? (
        <Files
          project={project}
          instructions={instructions.data}
          subagents={subagents.data}
          drafts={drafts}
          onDraft={set}
          onSaved={saved}
          saving={saving}
          onSaving={mark}
        />
      ) : (
        !error && <InstructionsSkeleton />
      )}
    </>
  );
};
