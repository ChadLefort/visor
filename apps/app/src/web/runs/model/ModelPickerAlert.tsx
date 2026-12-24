import type { Unavailable } from '@visor/shared/models/model-availability';
import { TriangleAlert } from 'lucide-react';
import type { FC } from 'react';

import type { ChosenModel } from './availability';
import { RetryModel } from './ModelUnavailable';

type ModelPickerAlertProps = {
  ids: AlertIds;
  model: ChosenModel & { name: string };
  unavailable: Unavailable;
};

export type AlertIds = { title: string; reason: string };

const sentence = (reason: string) => (reason.endsWith('.') ? reason : `${reason}.`);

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
