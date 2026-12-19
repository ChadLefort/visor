import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import type { CouncilFile, CouncilFiles } from '@visor/shared/agents/council-files';
import type { InstructionsFile } from '@visor/shared/agents/instructions';
import type { SubagentFile, SubagentFiles } from '@visor/shared/agents/subagent-files';
import type { Project } from '@visor/shared/projects/projects';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { use, useEffect, useEffectEvent, useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Form } from 'react-aria-components';

import { useDashboardPart } from '~/web/data/dashboard';
import { PageTabs } from '~/web/panels/PageTabs';

import { AgentsRootField } from './DirectorySettings';
import { SettingsDraftContext } from './draft-context';
import { CouncilEditor } from './instructions/CouncilEditor';
import {
  councilFileId,
  councilFilesOptions,
  draftKey,
  draftProject,
  instructionsOptions,
  LIST_COUNTS,
  subagentFileId,
  subagentFilesOptions,
} from './instructions/data';
import { NewDefinition } from './instructions/DefinitionDialogs';
import { FileEditor } from './instructions/FileEditor';
import { FileList } from './instructions/FileList';
import { COUNCIL_KIND, SUBAGENT_KIND } from './instructions/kinds';
import { ProjectInstructionsLimit } from './instructions/ProjectInstructionsLimit';
import { SubagentEditor } from './instructions/SubagentEditor';
import { InstructionsSkeleton } from './InstructionsSkeleton';
import { useRememberCounts } from './remembered-counts';
import type { SectionProps } from './sections';
import './assets/instructions.css';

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

const ACTIVE = { exact: true, includeSearch: true, explicitUndefined: true };

// A tab holding an unsaved edit says so, since its files aren't in the list while another shows.
const Unsaved: FC<{ shown: boolean }> = ({ shown }) =>
  shown && <span className="instructions-unsaved" role="img" aria-label="Unsaved edits" />;

type ScopeTabsProps = {
  projects: readonly Project[];
  project?: Project;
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
  directory: ReactNode;
};

type Opened = {
  subagent?: SubagentFile;
  council?: CouncilFile;
  file?: InstructionsFile;
  id: string;
};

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

const visorDirectory = (directories: SubagentFiles['folders'], project: Project | undefined) =>
  directories.find((it) => it.scope === (project ? 'project' : 'global') && it.folder === 'visor')
    ?.path ?? '';

type NewFileProps = Pick<FilesProps, 'project' | 'subagents' | 'councils'> & {
  kind: 'subagent' | 'council';
  onClose: () => void;
  onCreated: (id: string) => void;
};

const NewFile: FC<NewFileProps> = ({ kind, project, subagents, councils, onClose, onCreated }) =>
  kind === 'subagent' ? (
    <NewDefinition
      kind={SUBAGENT_KIND}
      project={project?.path}
      directory={visorDirectory(subagents.folders, project)}
      onClose={onClose}
      onCreated={onCreated}
    />
  ) : (
    <NewDefinition
      kind={COUNCIL_KIND}
      project={project?.path}
      directory={visorDirectory(councils.folders, project)}
      onClose={onClose}
      onCreated={onCreated}
    />
  );

const Files: FC<FilesProps> = ({
  project,
  instructions,
  subagents,
  councils,
  drafts,
  onDraft,
  directory,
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
        directory={directory}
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
        [LIST_COUNTS.files]: instructions.data.length,
        [LIST_COUNTS.subagents]: subagents.data.files.length,
        [LIST_COUNTS.councils]: councils.data.files.length,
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
  const directory = (standIn: boolean) =>
    !project && (
      <Form className="instructions-folder" onSubmit={draft?.submit} inert={standIn}>
        <AgentsRootField value={value} onChange={onChange} disabled={disabled} standIn={standIn} />
      </Form>
    );

  return (
    <>
      {notice}
      <div className="instructions-scope">
        <ScopeTabs
          projects={projects}
          project={project}
          unsaved={new Set(Object.keys(drafts).map(draftProject))}
        />
        <ProjectInstructionsLimit settings={value} disabled={disabled} />
      </div>
      {/* A failed background refetch keeps the editor and its unsaved text. */}
      {instructions.data && subagents.data && councils.data ? (
        <Files
          project={project}
          instructions={instructions.data}
          subagents={subagents.data}
          councils={councils.data}
          drafts={drafts}
          onDraft={set}
          directory={directory(false)}
        />
      ) : error ? (
        directory(false)
      ) : (
        <InstructionsSkeleton folder={directory(true)} />
      )}
    </>
  );
};
