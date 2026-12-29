import { CodeView } from '@pierre/diffs/react';
import type { CodeViewFileItem, CodeViewHandle, CodeViewReactOptions } from '@pierre/diffs/react';
import { fnv1a } from '@visor/shared/hashing/fnv1a';
import { useSyntaxTheme } from '@visor/ui/themes/syntax';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FC } from 'react';

import { DiffWorkerPool } from '../code-view/DiffWorkerPool';
import { highlightLanguage } from '../code-view/highlight-language';
import { markCodePreview, METRICS } from '../code-view/pierre';

import selectionCss from '../code-view/assets/review-selection.css?inline';
import '../code-view/assets/diff.css';

type Selection = { id: string; range: { start: number; end: number } };

const PREVIEW_OPTIONS = {
  overflow: 'scroll',
  unsafeCSS: selectionCss,
  disableFileHeader: true,
  itemMetrics: METRICS,
  enableLineSelection: true,
} satisfies CodeViewReactOptions<undefined, undefined>;

type CodeFileViewProps = { path: string; text: string; line?: number };

export const CodePreview: FC<CodeFileViewProps> = ({ path, text, line }) => {
  const view = useRef<CodeViewHandle<undefined, undefined>>(null);
  const [picked, setPicked] = useState<{ line?: number; selection: Selection | null }>();
  const target = line ? { id: path, range: { start: line, end: line } } : null;
  const version = fnv1a(text);
  const syntax = useSyntaxTheme();
  const themed = useMemo(() => ({ ...PREVIEW_OPTIONS, ...syntax }), [syntax]);

  const item: CodeViewFileItem = {
    id: path,
    type: 'file',
    file: {
      name: path,
      contents: text,
      lang: highlightLanguage(path),
      cacheKey: `${path}:${version}`,
    },
    version,
  };

  useEffect(() => {
    if (line) view.current?.scrollTo({ type: 'line', id: path, lineNumber: line, align: 'center' });
    else view.current?.scrollTo({ type: 'item', id: path, align: 'start' });
  }, [path, line]);

  return (
    <DiffWorkerPool>
      <CodeView
        ref={view}
        className="diff-preview code-file"
        containerRef={markCodePreview}
        items={[item]}
        options={themed}
        selectedLines={picked && picked.line === line ? picked.selection : target}
        onSelectedLinesChange={(selection) => setPicked({ line, selection })}
      />
    </DiffWorkerPool>
  );
};
