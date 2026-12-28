import type { ClassifierResult, Models } from '@earendil-works/pi-ai';

const NOT_SENT =
  'Classifier models on the owner’s computer can’t be used from a VM. Ask a chat model instead.';

export const refuseClassifiers = (models: Models): Models => {
  const classify: Models['classify'] = async (
    model,
    context,
    options,
  ): Promise<ClassifierResult> =>
    (await models.checkAuth(model.provider).catch(() => undefined)) &&
    models.getModelOfType('classifier', model.provider, model.id)
      ? models.classify(model, context, options)
      : {
          api: model.api,
          provider: model.provider,
          model: model.id,
          answers: {},
          stopReason: 'error',
          errorMessage: NOT_SENT,
          timestamp: Date.now(),
        };

  return new Proxy(models, {
    get: (target, property) =>
      property === 'classify' ? classify : (Reflect.get(target, property) as unknown),
  });
};
