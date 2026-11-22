import { OpenInEditor } from '@visor/editor/open-in/OpenInEditor';
import type * as React from 'react';
import { lazy, Suspense, useContext } from 'react';

import { CodeOutput } from '@/web/shared/markdown/CodeOutput';
import { projectFile } from '@/web/shared/markdown/file-reference';
import { Markdown } from '@/web/shared/markdown/Markdown';
import { ToolFolder } from '@/web/shared/markdown/tool-folder';

import type { toolPresentation } from '../presentation';
import '../assets/skill.css';

// Pierre's diff renderer only loads once an edit is opened.
const EditDiff = lazy(() => import('./EditDiff').then((module) => ({ default: module.EditDiff })));

type ToolOutputProps = {
  presentation: ReturnType<typeof toolPresentation>;
  fallback?: string;
  running?: boolean;
};

const ResultText: React.FC<ToolOutputProps> = ({ presentation, fallback = '', running }) => {
  // A successful edit's result only says it worked, which its diff already shows.
  if (presentation.edits?.applied) return null;

  if (presentation.language && presentation.text)
    return (
      <div className="activity-result">
        <CodeOutput
          text={presentation.text}
          language={presentation.language}
          plain={running}
          startLine={presentation.startLine}
        />
      </div>
    );

  return (
    <div className="activity-result">
      <Markdown text={presentation.text || fallback} />
    </div>
  );
};

type FileActionsProps = { file: NonNullable<ToolOutputProps['presentation']['file']> };

// Visor's own editor, or the desktop app's installed one; without either this is empty and hidden.
const FileActions = ({ file }: FileActionsProps) => {
  const folder = useContext(ToolFolder);
  const path = folder && projectFile(folder, file.path);

  if (!folder || !path) return null;

  return (
    <div className="activity-file-actions">
      <OpenInEditor folder={folder} path={path} line={file.line} />
    </div>
  );
};

type ToolInputProps = Pick<ToolOutputProps['presentation'], 'command' | 'fields'>;

const ToolInput = ({ command, fields }: ToolInputProps) => (
  <>
    {command && (
      <p className="activity-command">
        <span className="activity-prompt">{command.folder ? `${command.folder} $` : '$'}</span>{' '}
        {command.text}
      </p>
    )}
    {fields.length > 0 && (
      <dl className="activity-fields">
        {fields.map((field) => (
          <div key={field.name}>
            <dt>{field.name}</dt>
            <dd>{field.value}</dd>
          </div>
        ))}
      </dl>
    )}
  </>
);

export const ToolOutput: React.FC<ToolOutputProps> = ({
  presentation,
  fallback = 'No output returned.',
  running,
}) => (
  <>
    {presentation.skill && (
      <header className="skill-metadata">
        <strong>{presentation.skill.name}</strong>
        {presentation.skill.path && <code>{presentation.skill.path}</code>}
        {presentation.skill.description && <p>{presentation.skill.description}</p>}
      </header>
    )}
    {presentation.file && <FileActions file={presentation.file} />}
    <ToolInput command={presentation.command} fields={presentation.fields} />
    {presentation.inputCode && (
      <details open className="payload-details">
        <summary>{presentation.inputCode.label}</summary>
        <CodeOutput
          text={presentation.inputCode.text}
          language={presentation.inputCode.language}
          startLine={presentation.file ? 1 : undefined}
        />
      </details>
    )}
    {presentation.edits && (
      <Suspense fallback={<div className="edit-diffs" aria-busy="true" />}>
        <EditDiff
          path={presentation.edits.path}
          edits={presentation.edits.changes}
          patch={presentation.edits.patch}
          running={running}
        />
      </Suspense>
    )}
    <ResultText presentation={presentation} fallback={fallback} running={running} />
    {presentation.notices.map((notice) => (
      <p key={notice} className="activity-notice">
        {notice}
      </p>
    ))}
  </>
);
