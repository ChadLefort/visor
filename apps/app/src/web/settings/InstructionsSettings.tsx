import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import type { CouncilFile, CouncilFiles } from '@visor/shared/council-files';
import type { InstructionsFile } from '@visor/shared/instructions';
import type { SubagentFile, SubagentFiles } from '@visor/shared/subagent-files';
import type { Project } from '@visor/shared/types';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { type FC, type ReactNode, use, useEffect, useEffectEvent, useState } from 'react';
import { Form } from 'react-aria-components';

import { useDashboardPart } from '@/web/data/dashboard';
import { PageTabs } from '@/web/panels/PageTabs';

import { SettingsDraftContext } from './draft-context';
import { AgentsRootField } from './FolderSettings';
import { CouncilEditor } from './instructions/CouncilEditor';
import {
  councilFileId,
  councilFilesOptions,
  draftKey,
  draftProject,
  instructionsOptions,
  subagentFileId,
  subagentFilesOptions,
} from './instructions/data';
import { NewDefinition } from './instructions/DefinitionDialogs';
import { FileEditor } from './instructions/FileEditor';
import { FileList } from './instructions/FileList';
import { COUNCIL_KIND, SUBAGENT_KIND } from './instructions/kinds';
import { SubagentEditor } from './instructions/SubagentEditor';
import { InstructionsSkeleton } from './InstructionsSkeleton';
import { useRememberCounts } from './remembered-counts';
import type { SectionProps } from './sections';
import './assets/instructions.css';

// Unsaved text by file, kept while the page is open, so a look at another file or project loses
// nothing and any of them holds the page.
const useDrafts = (onEditingChange: SectionProps['onEditingChange']) => {
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const pageGone = useEffectEvent(() => onEditingChange(false));

  useEffect(() => () => pageGone(), []);

  const set = (key: string, text: string | undefined) => {
    const rest = Object.entries(drafts).filter(([kept]) => kept !== key);
    const next = Object.fromEntries(text === undefined ? rest : [...rest, [key, text]]);

    setDrafts(next);
    onEditingChange(Object.keys(next).length > 0, true);
  };

  return { drafts, set };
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
  const councils = useQuery({ ...councilFilesOptions(project?.path), enabled: known });

  return { projects: projects.data ?? [], project, instructions, subagents, councils };
};

type FilesProps = {
  project?: Project;
  instructions: InstructionsFile[];
  subagents: SubagentFiles;
  councils: CouncilFiles;
  drafts: Readonly<Record<string, string>>;
  onDraft: (key: string, text: string | undefined) => void;
  /** Where the subagents every project gets are read from, set under their heading. */
  folder: ReactNode;
};

type Opened = {
  subagent?: SubagentFile;
  council?: CouncilFile;
  file?: InstructionsFile;
  id: string;
};

// The file the page's `file` names in this scope, or the first instructions file without one.
const useOpened = (
  project: Project | undefined,
  {
    instructions,
    subagents,
    councils,
  }: Pick<FilesProps, 'instructions' | 'subagents' | 'councils'>,
): Opened => {
  const fileId = useSearch({ strict: false, select: (search) => search.file });
  const scope = project ? 'project' : 'global';
  const own = <F extends { scope: string }>(file: F) => file.scope === scope;
  const subagent = subagents.files.find((it) => own(it) && subagentFileId(it) === fileId);
  const council = councils.files.find((it) => own(it) && councilFileId(it) === fileId);
  const file = instructions.find((it) => it.name === fileId) ?? instructions[0];

  if (subagent) return { subagent, id: subagentFileId(subagent) };

  if (council) return { council, id: councilFileId(council) };

  return { file, id: file?.name ?? '' };
};

// Visor's folder for this scope, where a new subagent or council goes.
const visorFolder = (folders: SubagentFiles['folders'], project: Project | undefined) =>
  folders.find((it) => it.scope === (project ? 'project' : 'global') && it.folder === 'visor')
    ?.path ?? '';

type NewFileProps = Pick<FilesProps, 'project' | 'subagents' | 'councils'> & {
  kind: 'subagent' | 'council';
  onClose: () => void;
  /** With its `file` search param. */
  onCreated: (id: string) => void;
};

// The dialog that names a new subagent or council, in Visor's folder for this scope.
const NewFile: FC<NewFileProps> = ({ kind, project, subagents, councils, onClose, onCreated }) =>
  kind === 'subagent' ? (
    <NewDefinition
      kind={SUBAGENT_KIND}
      project={project?.path}
      folder={visorFolder(subagents.folders, project)}
      onClose={onClose}
      onCreated={onCreated}
    />
  ) : (
    <NewDefinition
      kind={COUNCIL_KIND}
      project={project?.path}
      folder={visorFolder(councils.folders, project)}
      onClose={onClose}
      onCreated={onCreated}
    />
  );

// The list beside the open file, and the dialog that names a new subagent or council.
const Files: FC<FilesProps> = ({
  project,
  instructions,
  subagents,
  councils,
  drafts,
  onDraft,
  folder,
}) => {
  const navigate = useNavigate();
  const [adding, setAdding] = useState<'subagent' | 'council'>();
  // The definition New just made, which opens on Write rather than Preview until it's saved.
  const [created, setCreated] = useState<string>();
  const opened = useOpened(project, { instructions, subagents, councils });
  const key = draftKey(project?.path, opened.id);

  const open = (id?: string) =>
    void navigate({
      to: '/settings/$section',
      params: { section: 'instructions' },
      search: { project: project?.path, file: id },
      replace: true,
    });

  const edits = { project, draft: drafts[key], onDraft: (text?: string) => onDraft(key, text) };

  return (
    <div className="instructions-panes" data-setting-id="instructions.files">
      <FileList
        project={project}
        instructions={instructions}
        subagents={subagents.files}
        councils={councils}
        current={opened.id}
        unsaved={new Set(Object.keys(drafts))}
        onNew={setAdding}
        folder={folder}
      />
      {opened.subagent && (
        <SubagentEditor
          key={key}
          {...edits}
          file={opened.subagent}
          isNew={created === opened.id}
          onSaved={() => setCreated(undefined)}
          onMoved={(next) => open(next && subagentFileId(next))}
        />
      )}
      {opened.council && (
        <CouncilEditor
          key={key}
          {...edits}
          file={opened.council}
          isNew={created === opened.id}
          onSaved={() => setCreated(undefined)}
          onMoved={(next) => open(next && councilFileId(next))}
        />
      )}
      {!opened.subagent && !opened.council && opened.file && (
        <FileEditor key={key} {...edits} file={opened.file} />
      )}
      {adding && (
        <NewFile
          kind={adding}
          project={project}
          subagents={subagents}
          councils={councils}
          onClose={() => setAdding(undefined)}
          onCreated={(id) => {
            setAdding(undefined);
            setCreated(id);
            open(id);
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
export const InstructionsSettings: FC<SectionProps> = ({
  value,
  onChange,
  disabled,
  onEditingChange,
}) => {
  const { projects, project, instructions, subagents, councils } = useScope();
  const draft = use(SettingsDraftContext);
  const { drafts, set } = useDrafts(onEditingChange);
  const error = instructions.error ?? subagents.error ?? councils.error;

  useRememberCounts(
    instructions.data &&
      subagents.data &&
      councils.data && {
        'instructions:files': instructions.data.length,
        'instructions:subagents': subagents.data.files.length,
        'instructions:councils': councils.data.files.length,
        // Whether each file is there, and has text, which opens it on Preview.
        ...Object.fromEntries(
          instructions.data.flatMap((file) => [
            [`instructions:${file.name}:missing`, Number(file.state === 'missing')],
            [`instructions:${file.name}:empty`, Number(!file.text.trim())],
          ]),
        ),
      },
  );

  const notice = error && (
    <ErrorNotice
      retry={() => {
        void instructions.refetch();
        void subagents.refetch();
        void councils.refetch();
      }}
    >
      {errorText(error)}
    </ErrorNotice>
  );

  // A setting like any other, saved with the page's Save bar, so it's every project's alone. While
  // the files load it's a stand-in of the same shape, which a settings search waits past, since
  // the field that loads takes its place.
  const folder = (standIn: boolean) =>
    !project && (
      <Form className="instructions-folder" onSubmit={draft?.submit} inert={standIn}>
        <AgentsRootField value={value} onChange={onChange} disabled={disabled} standIn={standIn} />
      </Form>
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
      {instructions.data && subagents.data && councils.data ? (
        <Files
          project={project}
          instructions={instructions.data}
          subagents={subagents.data}
          councils={councils.data}
          drafts={drafts}
          onDraft={set}
          folder={folder(false)}
        />
      ) : error ? (
        // An agents folder Visor can't read is put right here, so its field stays when the files fail.
        folder(false)
      ) : (
        <InstructionsSkeleton folder={folder(true)} />
      )}
    </>
  );
};
