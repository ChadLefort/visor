import type { ModelOption } from '@visor/shared/types';

export const modelKey = (model: ModelOption) => JSON.stringify([model.provider, model.id]);
