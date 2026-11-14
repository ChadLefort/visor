import { TriangleAlert } from 'lucide-react';
import type { FC } from 'react';

import type { ChosenModel, Unavailable } from './availability';
import { RetryModel } from './ModelUnavailable';

type ModelPickerAlertProps = {
  /** Its title's and reason's ids, which the picker's dialog is described by. */
  ids: AlertIds;
  model: ChosenModel & { name: string };
  unavailable: Unavailable;
};

export type AlertIds = { title: string; reason: string };

const sentence = (reason: string) => (reason.endsWith('.') ? reason : `${reason}.`);

/** Why the selected model can't run, at the top of the picker that changes it. */
export const ModelPickerAlert: FC<ModelPickerAlertProps> = ({ ids, model, unavailable }) => (
  <div className="model-picker-alert" role="note">
    <TriangleAlert size={16} aria-hidden="true" />
    <div>
      <strong id={ids.title}>{model.name} is unavailable</strong>
      <p id={ids.reason}>{sentence(unavailable.reason)}</p>
      <RetryModel model={model} unavailable={unavailable} />
    </div>
  </div>
);
