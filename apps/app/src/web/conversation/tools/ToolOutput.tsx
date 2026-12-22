import { getFiletypeFromFileName } from '@pierre/diffs';
import { OpenInEditor } from '@visor/editor/open-in/OpenInEditor';
import type { CodeSource, ToolPresentation } from '@visor/shared/transcript/tool-presentation';
import type * as React from 'react';
import { lazy, Suspense, useContext } from 'react';

import { CodeOutput } from '~/web/shared/markdown/CodeOutput';
import { projectFile } from '~/web/shared/markdown/file-reference';
import { Markdown } from '~/web/shared/markdown/Markdown';
import { ToolDirectory } from '~/web/shared/markdown/tool-directory';
import '../assets/skill.css';

const EditDiff = lazy(() => import('./EditDiff').then((module) => ({ default: module.EditDiff })));

type ToolOutputProps = {
  presentation: ToolPresentation;
  fallback?: string;
  running?: boolean;
};

const languageOf = (source: CodeSource) =>
  'path' in source ? getFiletypeFromFileName(source.path) : source.language;

const ResultText: React.FC<ToolOutputProps> = ({ presentation, fallback = '', running }) => {
  if (presentation.edits?.applied) return null;

  const language = presentation.source && languageOf(presentation.source);

  if (language && presentation.text) {
    return (
      <div className="activity-result">
        <CodeOutput
          text={presentation.text}
          language={language}
          plain={running}
          startLine={presentation.startLine}
        />
      </div>
    );
  }

  return (
    <div className="activity-result">
      <Markdown text={presentation.text || fallback} />
    </div>
  );
};

type FileActionsProps = { file: NonNullable<ToolOutputProps['presentation']['file']> };

const FileActions = ({ file }: FileActionsProps) => {
  const directory = useContext(ToolDirectory);
  const path = directory && projectFile(directory, file.path);

  if (!directory || !path) return null;

  return (
    <div className="activity-file-actions">
      <OpenInEditor folder={directory} path={path} line={file.line} />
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
          language={languageOf(presentation.inputCode.source) ?? 'text'}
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
