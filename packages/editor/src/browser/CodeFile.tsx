import { useQuery } from '@tanstack/react-query';
import type { CodeFile as FileContent } from '@visor/shared/code/code';
import { codeImageType } from '@visor/shared/images/local-images';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { useSyntaxTheme } from '@visor/ui/themes/syntax';
import { lazy, Suspense } from 'react';
import type { FC } from 'react';
import { useStore } from 'zustand';

import { FileEditor } from '../file-editor/load-editor';
import { OpenInEditor } from '../open-in/OpenInEditor';
import { codeLargeFileOptions, shownCodeFileOptions } from '../queries';
import { editorSettings } from '../settings/store';
import { CodeImage } from './CodeImage';
import { CodeFileSkeleton, PreviewLinesSkeleton } from './CodeSkeleton';

const CodePreview = lazy(() =>
  import('./CodeFileView').then((module) => ({ default: module.CodePreview })),
);

type CodeFileProps = {
  directory: string;
  path: string;
  line?: number;
  editor?: boolean;
  autoFocus?: boolean;
  onCursor?: (line: number) => void;
};

const isSvg = (path: string) => codeImageType(path) === 'image/svg+xml';

export const CodeFile: FC<CodeFileProps> = (props) => {
  const { directory, path, editor, autoFocus } = props;

  if (codeImageType(path) && !isSvg(path)) {
    return <CodeImage directory={directory} path={path} editor={editor} takeFocus={autoFocus} />;
  }

  return <CodeFileText {...props} />;
};

const CodeFileText: FC<CodeFileProps> = ({
  directory,
  path,
  line,
  editor,
  autoFocus,
  onCursor,
}) => {
  const file = useQuery(shownCodeFileOptions(directory, path));

  if (file.isPending) return <CodeFileSkeleton label="Opening the file" editor={editor} />;

  if (!file.data) {
    return (
      <ErrorNotice
        retry={() => {
          void file.refetch();
        }}
      >
        {errorText(file.error)}
      </ErrorNotice>
    );
  }

  const current = file.data.path === path;

  if ('unavailable' in file.data) {
    return (
      <FileWithoutText
        directory={directory}
        file={file.data}
        line={line}
        current={current}
        editor={editor}
        focusEditor={autoFocus}
        onCursor={onCursor}
        isPlaceholder={file.isPlaceholderData}
      />
    );
  }

  return (
    <ReadableCodeFile
      directory={directory}
      file={file.data}
      line={current ? line : undefined}
      isPlaceholder={file.isPlaceholderData}
      editor={editor}
      focusEditor={autoFocus}
      onCursor={(cursorLine) => {
        if (!file.isPlaceholderData) onCursor?.(cursorLine);
      }}
    />
  );
};

type FileWithoutTextProps = Pick<CodeFileProps, 'directory' | 'line' | 'editor' | 'onCursor'> & {
  focusEditor?: boolean;
  file: Extract<FileContent, { unavailable: string }>;
  current: boolean;
  isPlaceholder: boolean;
};

const FileWithoutText: FC<FileWithoutTextProps> = ({
  directory,
  file,
  line,
  current,
  editor,
  focusEditor,
  onCursor,
  isPlaceholder,
}) => {
  if (isSvg(file.path)) {
    return (
      <CodeImage directory={directory} path={file.path} editor={editor} takeFocus={focusEditor} />
    );
  }

  if (!file.largeStamp || !editor) {
    return (
      <UnavailableCodeFile
        directory={directory}
        file={file}
        line={line}
        isPlaceholder={isPlaceholder}
      />
    );
  }

  if (isPlaceholder) return <CodeFileSkeleton label="Opening the file" editor />;

  return (
    <LargeCodeFile
      directory={directory}
      path={file.path}
      stamp={file.largeStamp}
      line={current ? line : undefined}
      focusEditor={focusEditor}
      onCursor={onCursor}
    />
  );
};

type LargeCodeFileProps = Pick<CodeFileProps, 'directory' | 'path' | 'line' | 'onCursor'> & {
  stamp: string;
  focusEditor?: boolean;
};

const LargeCodeFile: FC<LargeCodeFileProps> = ({
  directory,
  path,
  line,
  onCursor,
  stamp,
  focusEditor,
}) => {
  const file = useQuery(codeLargeFileOptions(directory, path, stamp));

  if (file.isPending) return <CodeFileSkeleton label="Opening the file" editor />;

  if (!file.data) {
    return (
      <ErrorNotice
        retry={() => {
          void file.refetch();
        }}
      >
        {errorText(file.error)}
      </ErrorNotice>
    );
  }

  if ('unavailable' in file.data) {
    return (
      <UnavailableCodeFile
        directory={directory}
        file={file.data}
        line={line}
        isPlaceholder={false}
      />
    );
  }

  return (
    <ReadableCodeFile
      directory={directory}
      file={file.data}
      line={line}
      isPlaceholder={false}
      editor
      focusEditor={focusEditor}
      onCursor={onCursor}
    />
  );
};

type UnavailableCodeFileProps = Pick<CodeFileProps, 'directory' | 'line'> & {
  file: Extract<FileContent, { unavailable: string }>;
  isPlaceholder: boolean;
};

const UnavailableCodeFile: FC<UnavailableCodeFileProps> = ({
  directory,
  file,
  line,
  isPlaceholder,
}) => (
  <>
    <div className="editor-file-actions">
      <OpenInEditor
        external
        folder={directory}
        path={file.path}
        line={line}
        isDisabled={isPlaceholder}
      />
    </div>
    <p className="code-unavailable">{file.unavailable}</p>
  </>
);

type ReadableCodeFileProps = Omit<CodeFileProps, 'path' | 'autoFocus'> & {
  file: Extract<FileContent, { text: string }>;
  isPlaceholder: boolean;
  focusEditor?: boolean;
};

const ReadableCodeFile: FC<ReadableCodeFileProps> = ({
  directory,
  file,
  line,
  isPlaceholder,
  editor,
  focusEditor,
  onCursor,
}) => (
  <>
    {!editor && (
      <div className="editor-file-actions">
        <OpenInEditor
          external
          folder={directory}
          path={file.path}
          line={line}
          isDisabled={isPlaceholder}
        />
      </div>
    )}
    <Suspense
      fallback={
        editor ? (
          <CodeFileSkeleton label="Loading the code view" editor />
        ) : (
          <PreviewLinesSkeleton label="Loading the code view" />
        )
      }
    >
      <FileSurface
        directory={directory}
        file={file}
        isPlaceholder={isPlaceholder}
        editor={editor}
        view={{ line, autoFocus: focusEditor, onCursor }}
      />
    </Suspense>
  </>
);

type FileSurfaceProps = Pick<CodeFileProps, 'directory' | 'editor'> & {
  file: Extract<FileContent, { text: string }>;
  isPlaceholder: boolean;
  view: Pick<CodeFileProps, 'line' | 'autoFocus' | 'onCursor'>;
};

const FileSurface: FC<FileSurfaceProps> = ({ directory, file, isPlaceholder, editor, view }) => {
  const inApp = useStore(editorSettings, ({ inApp }) => inApp);
  const { theme } = useSyntaxTheme();

  // oxlint-disable-next-line visor/comments
  // While the next file loads this is still the last one, and it might be from another directory, so
  // it mustn't open under this one's name.
  if (editor && isPlaceholder) return <CodeFileSkeleton label="Opening the file" editor />;

  if (editor) {
    return (
      <FileEditor
        // Whether it can be edited is settled as it opens, and a big file's far from worth following.
        key={`${directory}\0${file.path}\0${file.refused ?? ''}\0${file.large ? file.revision : ''}`}
        directory={directory}
        file={file}
        colors={file.highlight?.theme === theme ? file.highlight : undefined}
        readOnly={!inApp}
        {...view}
      />
    );
  }

  if (isSvg(file.path)) return <CodeImage directory={directory} path={file.path} editor={editor} />;

  return <CodePreview path={file.path} text={file.text} line={view.line} />;
};
