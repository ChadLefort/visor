import type { GitAction, GitOperation } from '@visor/shared/git';
import { Button } from '@visor/ui/controls';
import { Sparkles, TriangleAlert } from 'lucide-react';
import type { FC } from 'react';

// A rebase names what it goes onto; the others name what they bring in.
const VERBS: Record<GitOperation['kind'], { verb: string; onto: string }> = {
  rebase: { verb: 'Rebasing', onto: ' onto' },
  merge: { verb: 'Merging', onto: '' },
  'cherry-pick': { verb: 'Cherry-picking', onto: '' },
  revert: { verb: 'Reverting', onto: '' },
};

type ConflictBannerProps = {
  operation: GitOperation;
  run: (action: GitAction) => unknown;
  onAsk: () => void;
  onOpen: (path: string) => void;
};

/** A rebase, merge or cherry-pick that stopped, with its conflicts and the ways out. */
export const ConflictBanner: FC<ConflictBannerProps> = ({ operation, run, onAsk, onOpen }) => {
  const { kind, onto, conflicts, step, total } = operation;
  const count = conflicts.length;

  return (
    <section className="git-conflict" aria-label="Conflicts">
      <p>
        <TriangleAlert size={15} aria-hidden="true" />
        <span>
          {VERBS[kind].verb}
          {onto && (
            <>
              {VERBS[kind].onto}
              <code> {onto}</code>
            </>
          )}
          {step && total ? ` (step ${step} of ${total})` : ''}
          {count
            ? ` stopped on ${count} ${count === 1 ? 'conflict' : 'conflicts'}. Resolve them, then continue.`
            : ' is waiting to continue.'}
        </span>
      </p>
      {count > 0 && (
        <ul>
          {conflicts.map((path) => (
            <li key={path}>
              <Button className="button button-quiet mono" onPress={() => onOpen(path)}>
                {path}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="git-conflict-actions">
        {count > 0 && (
          <Button className="button button-primary" onPress={onAsk}>
            <Sparkles size={15} aria-hidden="true" />
            Ask Visor to resolve
          </Button>
        )}
        {/* Once nothing conflicts, continuing is the next step. */}
        <Button
          className={count ? 'button' : 'button button-primary'}
          isDisabled={count > 0}
          onPress={() => run({ kind: 'continue' })}
        >
          Continue
        </Button>
        <Button className="button button-danger" onPress={() => run({ kind: 'abort' })}>
          Abort
        </Button>
      </div>
    </section>
  );
};
