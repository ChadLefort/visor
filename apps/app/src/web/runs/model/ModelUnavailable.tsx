import type { Unavailable } from '@visor/shared/models/model-availability';
import { errorText } from '@visor/ui/api';
import { TriangleAlert } from 'lucide-react';
import type { FC } from 'react';
import { Button } from 'react-aria-components';

import { useRetryModel } from './availability';
import type { ChosenModel } from './availability';

type RetryModelProps = { model: ChosenModel; unavailable: Unavailable };

export const RetryModel: FC<RetryModelProps> = ({ model, unavailable }) => {
  const retry = useRetryModel();

  return (
    <>
      {unavailable.kind === 'refused' && (
        <Button
          className="text-button"
          isDisabled={retry.isPending}
          onPress={() => retry.mutate({ provider: model.provider, modelId: model.modelId })}
        >
          Try it again
        </Button>
      )}
      {retry.error && <p role="alert">It wasn't cleared: {errorText(retry.error)}</p>}
    </>
  );
};

type ModelUnavailableProps = {
  model: ChosenModel & { name: string };
  unavailable: Unavailable;
  /** What happens meanwhile, like "Runs use your default model until it works again." */
  meanwhile?: string;
};

export const ModelUnavailable: FC<ModelUnavailableProps> = ({ model, unavailable, meanwhile }) => (
  <div className="notice notice-warning model-unavailable" role="note">
    <TriangleAlert size={17} aria-hidden="true" />
    <div>
      <p>
        <strong>{model.name} is unavailable:</strong> {unavailable.reason}. Pick another model.
        {meanwhile && ` ${meanwhile}`}
      </p>
      <RetryModel model={model} unavailable={unavailable} />
    </div>
  </div>
);
