import { getFiletypeFromFileName } from '@pierre/diffs';
import {
  CodeView,
  type CodeViewFileItem,
  type CodeViewHandle,
  type CodeViewReactOptions,
  WorkerPoolContextProvider,
} from '@pierre/diffs/react';
import { useSyntaxTheme } from '@visor/ui/themes/syntax';
import { type FC, type RefObject, useEffect, useMemo, useRef, useState } from 'react';

import { hashText } from '../code-view/hash-text';
import { isBundledLanguage } from '../code-view/highlight-language';
import { HIGHLIGHT_OPTIONS, markCodePreview, METRICS, WORKER_OPTIONS } from '../code-view/pierre';
import { WorkerSyntaxTheme } from '../code-view/worker';

import selectionCss from '../code-view/assets/review-selection.css?inline';
import '../code-view/assets/diff.css';

type Handle = CodeViewHandle<undefined, undefined>;

type Selection = { id: string; range: { start: number; end: number } };

const options = (unsafeCSS: string) =>
  ({
    overflow: 'scroll',
    unsafeCSS,
    disableFileHeader: true,
    itemMetrics: METRICS,
    enableLineSelection: true,
  }) satisfies CodeViewReactOptions<undefined, undefined>;

const PREVIEW_OPTIONS = options(selectionCss);

type CodeSurfaceProps = {
  view: RefObject<Handle | null>;
  path: string;
  text: string;
  line?: number;
  options: typeof PREVIEW_OPTIONS;
  selection: Selection | null;
  onSelect: (selection: Selection | null) => void;
};

// Read-only: no EditProvider, so Pierre only renders and selects lines.
const CodeSurface: FC<CodeSurfaceProps> = ({
  view,
  path,
  text,
  line,
  options: surfaceOptions,
  selection,
  onSelect,
}) => {
  const language = getFiletypeFromFileName(path);
  const version = hashText(text);
  const syntax = useSyntaxTheme();
  const themed = useMemo(() => ({ ...surfaceOptions, ...syntax }), [surfaceOptions, syntax]);

  const item: CodeViewFileItem = {
    id: path,
    type: 'file',
    file: {
      name: path,
      contents: text,
      lang: isBundledLanguage(language) ? language : 'text',
      cacheKey: `${path}:${version}`,
    },
    version,
  };

  // One view shows every file in turn, so a file opened without a line starts at its top rather than
  // where the last one was left.
  useEffect(() => {
    if (line) view.current?.scrollTo({ type: 'line', id: path, lineNumber: line, align: 'center' });
    else view.current?.scrollTo({ type: 'item', id: path, align: 'start' });
  }, [view, path, line]);

  return (
    <WorkerPoolContextProvider poolOptions={WORKER_OPTIONS} highlighterOptions={HIGHLIGHT_OPTIONS}>
      <WorkerSyntaxTheme />
      <CodeView
        ref={view}
        className="diff-preview code-file"
        containerRef={markCodePreview}
        items={[item]}
        options={themed}
        selectedLines={selection}
        onSelectedLinesChange={onSelect}
      />
    </WorkerPoolContextProvider>
  );
};

type CodeFileViewProps = { path: string; text: string; line?: number };

/** The finder's preview: the matched line stays marked until the owner picks another. */
export const CodePreview: FC<CodeFileViewProps> = ({ path, text, line }) => {
  const view = useRef<Handle>(null);
  const [picked, setPicked] = useState<{ line?: number; selection: Selection | null }>();
  const target = line ? { id: path, range: { start: line, end: line } } : null;

  return (
    <CodeSurface
      view={view}
      path={path}
      text={text}
      line={line}
      options={PREVIEW_OPTIONS}
      selection={picked && picked.line === line ? picked.selection : target}
      onSelect={(selection) => setPicked({ line, selection })}
    />
  );
};
