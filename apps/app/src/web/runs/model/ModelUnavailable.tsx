import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { TriangleAlert } from 'lucide-react';
import type { FC } from 'react';

import { type ChosenModel, type Unavailable, useRetryModel } from './availability';

type RetryModelProps = { model: ChosenModel; unavailable: Unavailable };

/** Try it again, for a model its provider refused, and why that didn't clear it. */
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

/** Says a chosen model can't run and why, beside the picker that changes it. */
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
