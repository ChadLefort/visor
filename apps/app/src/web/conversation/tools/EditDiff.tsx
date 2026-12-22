import { MultiFileDiff, PatchDiff } from '@pierre/diffs/react';
import { useQuery } from '@tanstack/react-query';
import { editDiffViews } from '@visor/editor/code-view/edit-diff';
import type { EditDiffView } from '@visor/editor/code-view/edit-diff';
import { EditDiffSchema } from '@visor/shared/code/edit-diff';
import type { EditDiffInput } from '@visor/shared/code/edit-diff';
import { editorApiPath } from '@visor/shared/code/paths';
import type { FileEdit } from '@visor/shared/transcript/tool-presentation';
import { post } from '@visor/ui/api';
import { useSyntaxTheme } from '@visor/ui/themes/syntax';
import { useState } from 'react';
import type { FC } from 'react';
import '@visor/editor/code-view/assets/diff.css';
import '../assets/edit-diff.css';

type EditDiffProps = { path: string; edits: FileEdit[]; patch?: string; running?: boolean };

type DiffProps = { view: EditDiffView; html: string | undefined };

// Pierre takes drawn HTML only as it mounts, so a diff is mounted once that's known.
const Diff: FC<DiffProps> = ({ view, html }) =>
  view.kind === 'patch' ? (
    <PatchDiff
      className="edit-diff themed-diff"
      patch={view.patch}
      options={view.options}
      prerenderedHTML={html}
      disableWorkerPool
    />
  ) : (
    <MultiFileDiff
      className="edit-diff themed-diff"
      oldFile={view.oldFile}
      newFile={view.newFile}
      options={view.options}
      prerenderedHTML={html}
      disableWorkerPool
    />
  );

const editDiffKey = (input: EditDiffInput) => ['edit-diff', input] as const;

const viewKey = (view: EditDiffView) =>
  view.kind === 'patch' ? view.patch : `${view.oldFile.contents}\u0000${view.newFile.contents}`;

export const EditDiff: FC<EditDiffProps> = ({ path, edits, patch, running = false }) => {
  const { theme, themeType } = useSyntaxTheme();
  const [coloredHere] = useState(running);

  const input: EditDiffInput = { path, edits, ...(patch ? { patch } : {}), theme, themeType };
  const views = editDiffViews(input);

  const served = useQuery({
    queryKey: editDiffKey(input),
    queryFn: () => post(editorApiPath('editDiff'), EditDiffSchema, input),
    enabled: !coloredHere,
    staleTime: Infinity,
    retry: false,
  });

  if (!coloredHere && served.isPending) return <div className="edit-diffs" aria-busy="true" />;

  return (
    <div className="edit-diffs">
      {views.map((view, at) => (
        <Diff key={viewKey(view)} view={view} html={served.data?.html?.[at]} />
      ))}
    </div>
  );
};
