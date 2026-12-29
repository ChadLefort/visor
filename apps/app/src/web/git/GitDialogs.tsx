import {
  actionVerb,
  AGENT_ASK,
  insteadOf,
  previewLists,
  undoNote,
} from '@visor/shared/git/action-words';
import type { GitAction, GitPreview } from '@visor/shared/git/git';
import { ConfirmDialog } from '@visor/ui/dialogs/ConfirmDialog';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import type { GitActions } from './git-actions';

type ListProps = { label: string; items: readonly string[] };

const isCode = (item: string) => !/\s/.test(item) || /^[a-f0-9]{7,} /.test(item);

const PreviewList: FC<ListProps> = ({ label, items }) => (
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
);

type PreviewBodyProps = { preview: GitPreview; onAlternative: (action: GitAction) => void };

export const PreviewBody: FC<PreviewBodyProps> = ({ preview, onAlternative }) => {
  const note = undoNote(preview);
  const others = preview.alternatives.filter((alternative) => alternative !== insteadOf(preview));

  return (
    <>
      <p>{preview.summary}</p>
      {preview.refused && <p className="git-preview-note">{preview.refused}</p>}
      {previewLists(preview).map((list) => (
        <PreviewList key={list.label} {...list} />
      ))}
      {note && <p className="git-preview-note">{note}</p>}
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

export const GitDialogs: FC<GitDialogsProps> = ({ asking, pending, close, confirm, run }) => {
  const instead = asking?.kind === 'preview' ? insteadOf(asking.preview) : undefined;

  return (
    <ConfirmDialog
      isOpen={asking !== undefined}
      onOpenChange={close}
      title={asking?.kind === 'preview' ? `${actionVerb(asking.action)}?` : AGENT_ASK.title}
      confirmLabel={
        instead?.label ??
        (asking?.kind === 'preview' ? actionVerb(asking.action) : AGENT_ASK.confirm)
      }
      pendingLabel="Running…"
      action={{ isPending: pending }}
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
