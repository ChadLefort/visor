import type { GitAction, GitPreview } from '@visor/shared/git';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Button } from '@visor/ui/controls';
import type { FC } from 'react';

import { actionVerb, insteadOf } from './action-names';
import type { GitActions } from './git-actions';

type ListProps = { label: string; items: readonly string[] | undefined };

// A path or a commit shows in code's face; a sentence, like what a stash carries, reads as prose.
const isCode = (item: string) => !/\s/.test(item) || /^[a-f0-9]{7,} /.test(item);

const PreviewList: FC<ListProps> = ({ label, items }) =>
  items?.length ? (
    <section className="git-preview-list" aria-label={label}>
      <h3>{label}</h3>
      <ul>
        {items.map((item) => (
          <li key={item} className={isCode(item) ? 'mono' : undefined}>
            {item}
          </li>
        ))}
      </ul>
    </section>
  ) : null;

type PreviewBodyProps = { preview: GitPreview; onAlternative: (action: GitAction) => void };

/** What an action would do, as the server said, with the other actions it offers instead. */
export const PreviewBody: FC<PreviewBodyProps> = ({ preview, onAlternative }) => {
  const others = preview.alternatives.filter((alternative) => alternative !== insteadOf(preview));

  return (
    <>
      <p>{preview.summary}</p>
      {preview.refused && <p className="git-preview-note">{preview.refused}</p>}
      <PreviewList label="It carries" items={preview.details} />
      <PreviewList label="It would lose" items={preview.lost} />
      <PreviewList label="It would stop on" items={preview.conflicts} />
      {!preview.undoable && !preview.refused && (
        <p className="git-preview-note">This can't be undone.</p>
      )}
      {others.length > 0 && (
        <div className="git-preview-alternatives">
          {others.map(({ label, action }) => (
            <Button key={label} className="button" onPress={() => onAlternative(action)}>
              {label}
            </Button>
          ))}
        </div>
      )}
    </>
  );
};

type GitDialogsProps = GitActions['dialogs'];

/**
 * The preview to confirm, or whether to run while an agent works. A refused action offers what the
 * server suggests in its place.
 */
export const GitDialogs: FC<GitDialogsProps> = ({ asking, pending, close, confirm, run }) => {
  const instead = asking?.kind === 'preview' ? insteadOf(asking.preview) : undefined;

  return (
    <ConfirmDialog
      isOpen={asking !== undefined}
      onOpenChange={close}
      title={asking?.kind === 'preview' ? `${actionVerb(asking.action)}?` : 'Visor is working here'}
      confirmLabel={
        instead?.label ?? (asking?.kind === 'preview' ? actionVerb(asking.action) : 'Run anyway')
      }
      pendingLabel="Running…"
      pending={pending}
      confirmDisabled={asking?.kind === 'preview' && Boolean(asking.preview.refused) && !instead}
      tone={asking?.kind === 'preview' && !asking.preview.lost.length ? 'primary' : 'stop'}
      onConfirm={() => void (instead ? run(instead.action) : confirm())}
    >
      {asking?.kind === 'preview' && (
        <PreviewBody preview={asking.preview} onAlternative={(action) => void run(action)} />
      )}
      {asking?.kind === 'agent' && <p>{asking.message}</p>}
    </ConfirmDialog>
  );
};
