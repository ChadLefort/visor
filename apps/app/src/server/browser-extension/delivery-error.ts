import { ExtensionDeliveryError } from '@visor/shared/browser/browser-extension';
import { ExtensionControlRefusedError } from '@visor/shared/browser/browser-extension-control';
import type { ErrorHandler } from 'hono';

import { failure } from '~/lib/http/middleware.server';

export const deliveryFailure: ErrorHandler = (error, context) => {
  if (error instanceof ExtensionDeliveryError) {
    return context.json({ error: error.message }, error.status);
  }

  if (error instanceof ExtensionControlRefusedError) {
    return context.json({ code: 'controlRefused' }, 503);
  }

  return failure(error, context);
};
