import { useQuery } from '@tanstack/react-query';
import type { CodeFile as FileContent } from '@visor/shared/code/code';
import { codeImageType } from '@visor/shared/images/local-images';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { useSyntaxTheme } from '@visor/ui/themes/syntax';
import { type FC, lazy, Suspense } from 'react';
import { useStore } from 'zustand';

import { FileEditor } from '../file-editor/load-editor';
import { OpenInEditor } from '../open-in/OpenInEditor';
import { codeLargeFileOptions, shownCodeFileOptions } from '../queries';
import { editorSettings } from '../settings/store';
import { CodeImage } from './CodeImage';
import { CodeFileSkeleton, PreviewLinesSkeleton } from './CodeSkeleton';

// Pierre loads with the first preview, keeping it out of the main bundle.
const CodePreview = lazy(() =>
  import('./CodeFileView').then((module) => ({ default: module.CodePreview })),
);

type CodeFileProps = {
  folder: string;
  path: string;
  line?: number;
  /** The Code view's editor, rather than the finder's preview. */
  editor?: boolean;
  autoFocus?: boolean;
  onCursor?: (line: number) => void;
};

const isSvg = (path: string) => codeImageType(path) === 'image/svg+xml';

export const CodeFile: FC<CodeFileProps> = (props) => {
  const { folder, path, editor, autoFocus } = props;

  // An svg is also text to edit, so it goes on to the editor, which shows the picture first.
  if (codeImageType(path) && !isSvg(path))
    return <CodeImage folder={folder} path={path} editor={editor} takeFocus={autoFocus} />;

  return <CodeFileText {...props} />;
};

const CodeFileText: FC<CodeFileProps> = ({ folder, path, line, editor, autoFocus, onCursor }) => {
  const file = useQuery(shownCodeFileOptions(folder, path));

  if (file.isPending) return <CodeFileSkeleton label="Opening the file" editor={editor} />;

  if (!file.data)
    return (
      <ErrorNotice
        retry={() => {
          void file.refetch();
        }}
      >
        {errorText(file.error)}
      </ErrorNotice>
    );

  // The previous file stays up while the next one loads; its line belongs to the new one.
  const current = file.data.path === path;

  if ('unavailable' in file.data)
    return (
      <FileWithoutText
        folder={folder}
        file={file.data}
        line={line}
        current={current}
        editor={editor}
        focusEditor={autoFocus}
        onCursor={onCursor}
        isPlaceholder={file.isPlaceholderData}
      />
    );

  return (
    <ReadableCodeFile
      folder={folder}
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

type FileWithoutTextProps = Pick<CodeFileProps, 'folder' | 'line' | 'editor' | 'onCursor'> & {
  focusEditor?: boolean;
  file: Extract<FileContent, { unavailable: string }>;
  current: boolean;
  isPlaceholder: boolean;
};

const FileWithoutText: FC<FileWithoutTextProps> = ({
  folder,
  file,
  line,
  current,
  editor,
  focusEditor,
  onCursor,
  isPlaceholder,
}) => {
  // Too big to edit, which doesn't stop it showing.
  if (isSvg(file.path))
    return <CodeImage folder={folder} path={file.path} editor={editor} takeFocus={focusEditor} />;

  if (!file.largeStamp || !editor)
    return (
      <UnavailableCodeFile folder={folder} file={file} line={line} isPlaceholder={isPlaceholder} />
    );

  // While the next file loads this is still the last one.
  if (isPlaceholder) return <CodeFileSkeleton label="Opening the file" editor />;

  // The rest of a big file, which only the editor can hold, and it's a lot to send for a preview.
  return (
    <LargeCodeFile
      folder={folder}
      path={file.path}
      stamp={file.largeStamp}
      line={current ? line : undefined}
      focusEditor={focusEditor}
      onCursor={onCursor}
    />
  );
};

type LargeCodeFileProps = Pick<CodeFileProps, 'folder' | 'path' | 'line' | 'onCursor'> & {
  stamp: string;
  focusEditor?: boolean;
};

const LargeCodeFile: FC<LargeCodeFileProps> = ({
  folder,
  path,
  line,
  onCursor,
  stamp,
  focusEditor,
}) => {
  const file = useQuery(codeLargeFileOptions(folder, path, stamp));

  if (file.isPending) return <CodeFileSkeleton label="Opening the file" editor />;

  if (!file.data)
    return (
      <ErrorNotice
        retry={() => {
          void file.refetch();
        }}
      >
        {errorText(file.error)}
      </ErrorNotice>
    );

  if ('unavailable' in file.data)
    return (
      <UnavailableCodeFile folder={folder} file={file.data} line={line} isPlaceholder={false} />
    );

  return (
    <ReadableCodeFile
      folder={folder}
      file={file.data}
      line={line}
      isPlaceholder={false}
      editor
      focusEditor={focusEditor}
      onCursor={onCursor}
    />
  );
};

type UnavailableCodeFileProps = Pick<CodeFileProps, 'folder' | 'line'> & {
  file: Extract<FileContent, { unavailable: string }>;
  isPlaceholder: boolean;
};

const UnavailableCodeFile: FC<UnavailableCodeFileProps> = ({
  folder,
  file,
  line,
  isPlaceholder,
}) => (
  <>
    <div className="editor-file-actions">
      <OpenInEditor
        external
        folder={folder}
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
  folder,
  file,
  line,
  isPlaceholder,
  editor,
  focusEditor,
  onCursor,
}) => (
  <>
    {/* The editors have a status line for it, and keep the row to the file. */}
    {!editor && (
      <div className="editor-file-actions">
        <OpenInEditor
          external
          folder={folder}
          path={file.path}
          line={line}
          isDisabled={isPlaceholder}
        />
      </div>
    )}
    {/* Under the actions row a preview already shows, so only its lines. */}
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
        folder={folder}
        file={file}
        isPlaceholder={isPlaceholder}
        editor={editor}
        view={{ line, autoFocus: focusEditor, onCursor }}
      />
    </Suspense>
  </>
);

type FileSurfaceProps = Pick<CodeFileProps, 'folder' | 'editor'> & {
  file: Extract<FileContent, { text: string }>;
  isPlaceholder: boolean;
  view: Pick<CodeFileProps, 'line' | 'autoFocus' | 'onCursor'>;
};

const FileSurface: FC<FileSurfaceProps> = ({ folder, file, isPlaceholder, editor, view }) => {
  const inApp = useStore(editorSettings, ({ inApp }) => inApp);
  const { theme } = useSyntaxTheme();

  // While the next file loads this is still the last one, and it might be from another folder, so
  // it mustn't open under this one's name.
  if (editor && isPlaceholder) return <CodeFileSkeleton label="Opening the file" editor />;

  // Commenting doesn't depend on editing, so with editing off this is the same editor, read-only.
  if (editor)
    return (
      <FileEditor
        // Whether it can be edited is settled as it opens, and a big file's far from worth following.
        key={`${folder}\0${file.path}\0${file.refused ?? ''}\0${file.large ? file.revision : ''}`}
        folder={folder}
        file={file}
        // Read before the theme last changed, they'd be the old theme's.
        colors={file.highlight?.theme === theme ? file.highlight : undefined}
        readOnly={!inApp}
        {...view}
      />
    );

  // The finder has no editor to hold an svg's text, so there it's only a picture.
  if (isSvg(file.path)) return <CodeImage folder={folder} path={file.path} editor={editor} />;

  return <CodePreview path={file.path} text={file.text} line={view.line} />;
};
