import { useQuery } from '@tanstack/react-query';
import type { CodeFile as FileContent } from '@visor/shared/code/code';
import { codeImageType } from '@visor/shared/images/local-images';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { useSyntaxTheme } from '@visor/ui/themes/syntax';
import { lazy, Suspense, use, useEffect } from 'react';
import type { FC } from 'react';
import { useStore } from 'zustand';

import { FileEditor } from '../file-editor/load-editor';
import { useFileVisit } from '../file-editor/useFileVisit';
import { EditorHostContext } from '../host';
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

type ShownFileProps = CodeFileProps & { isPlaceholder: boolean };

const CodeFileText: FC<CodeFileProps> = (props) => {
  const { directory, path, line, editor } = props;
  const file = useQuery(shownCodeFileOptions(directory, path));

  if (file.isPending) return <CodeFileSkeleton label="Opening the file" editor={editor} />;

  if (!file.data) {
    return (
      <FailedCodeFile
        directory={directory}
        path={path}
        error={file.error}
        editor={editor}
        retry={() => void file.refetch()}
      />
    );
  }

  const shown = {
    ...props,
    path: file.data.path,
    line: file.data.path === path ? line : undefined,
    isPlaceholder: file.isPlaceholderData,
  };

  if ('unavailable' in file.data) return <FileWithoutText {...shown} file={file.data} />;

  return <ReadableCodeFile {...shown} file={file.data} />;
};

type FileWithoutTextProps = ShownFileProps & {
  file: Extract<FileContent, { unavailable: string }>;
};

const FileWithoutText: FC<FileWithoutTextProps> = ({ file, ...shown }) => {
  const { directory, path, editor, autoFocus, isPlaceholder } = shown;

  if (isSvg(path)) {
    return <CodeImage directory={directory} path={path} editor={editor} takeFocus={autoFocus} />;
  }

  if (!file.largeStamp || !editor) return <UnavailableCodeFile {...shown} file={file} />;

  if (isPlaceholder) return <CodeFileSkeleton label="Opening the file" editor />;

  return <LargeCodeFile {...shown} stamp={file.largeStamp} />;
};

const LargeCodeFile: FC<ShownFileProps & { stamp: string }> = ({ stamp, ...shown }) => {
  const { directory, path } = shown;
  const file = useQuery(codeLargeFileOptions(directory, path, stamp));

  if (file.isPending) return <CodeFileSkeleton label="Opening the file" editor />;

  if (!file.data) {
    return (
      <FailedCodeFile
        directory={directory}
        path={path}
        error={file.error}
        editor
        retry={() => void file.refetch()}
      />
    );
  }

  if ('unavailable' in file.data) return <UnavailableCodeFile {...shown} file={file.data} />;

  return <ReadableCodeFile {...shown} file={file.data} />;
};

const useNativeUnavailable = (
  report: boolean | undefined,
  directory: string,
  path: string,
  reason: string,
) => {
  const native = use(EditorHostContext)?.surface?.files;

  useEffect(() => {
    if (report) native?.unavailable(directory, path, reason);
  }, [native, report, directory, path, reason]);
};

type FailedCodeFileProps = Pick<CodeFileProps, 'directory' | 'path' | 'editor'> & {
  error: unknown;
  retry: () => void;
};

const FailedCodeFile: FC<FailedCodeFileProps> = ({ directory, path, error, editor, retry }) => {
  useNativeUnavailable(editor, directory, path, errorText(error));

  return <ErrorNotice retry={retry}>{errorText(error)}</ErrorNotice>;
};

const FileActions: FC<ShownFileProps> = ({ directory, path, line, isPlaceholder }) => (
  <div className="editor-file-actions">
    <OpenInEditor external folder={directory} path={path} line={line} isDisabled={isPlaceholder} />
  </div>
);

const UnavailableCodeFile: FC<FileWithoutTextProps> = ({ file, ...shown }) => {
  const { directory, path, editor, isPlaceholder } = shown;

  useNativeUnavailable(editor && !isPlaceholder, directory, path, file.unavailable);
  useFileVisit(directory, path, Boolean(editor) && !isPlaceholder);

  return (
    <>
      <FileActions {...shown} />
      <p className="code-unavailable">{file.unavailable}</p>
    </>
  );
};

type ReadableCodeFileProps = ShownFileProps & {
  file: Extract<FileContent, { text: string }>;
};

const ReadableCodeFile: FC<ReadableCodeFileProps> = ({ file, ...shown }) => {
  const { directory, path, line, editor, autoFocus, onCursor, isPlaceholder } = shown;
  const inApp = useStore(editorSettings, ({ inApp }) => inApp);
  const { theme } = useSyntaxTheme();

  if (editor && isPlaceholder) return <CodeFileSkeleton label="Opening the file" editor />;

  if (editor) {
    return (
      <Suspense fallback={<CodeFileSkeleton label="Loading the code view" editor />}>
        <FileEditor
          key={`${directory}\0${path}\0${file.refused ?? ''}\0${file.large ? file.revision : ''}`}
          directory={directory}
          file={file}
          colors={file.highlight?.theme === theme ? file.highlight : undefined}
          readOnly={!inApp}
          line={line}
          autoFocus={autoFocus}
          onCursor={onCursor}
        />
      </Suspense>
    );
  }

  return (
    <>
      <FileActions {...shown} />
      {isSvg(path) ? (
        <CodeImage directory={directory} path={path} />
      ) : (
        <Suspense fallback={<PreviewLinesSkeleton label="Loading the code view" />}>
          <CodePreview path={path} text={file.text} line={line} />
        </Suspense>
      )}
    </>
  );
};
