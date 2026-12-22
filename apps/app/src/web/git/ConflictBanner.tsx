import { operationWords } from '@visor/shared/git/action-words';
import type { GitAction, GitOperation } from '@visor/shared/git/git';
import { Sparkles, TriangleAlert } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

type ConflictBannerProps = {
  operation: GitOperation;
  run: (action: GitAction) => unknown;
  onAsk: () => void;
  onOpen: (path: string) => void;
};

export const ConflictBanner: FC<ConflictBannerProps> = ({ operation, run, onAsk, onOpen }) => {
  const { onto, conflicts } = operation;
  const { doing, stands } = operationWords(operation);
  const count = conflicts.length;

  return (
    <section className="git-conflict" aria-label="Conflicts">
      <p>
        <TriangleAlert size={15} aria-hidden="true" />
        <span>
          {doing}
          {onto && <code> {onto}</code>}
          {stands}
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
