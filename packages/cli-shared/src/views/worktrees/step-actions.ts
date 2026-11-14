type StepSetter<TStep extends string> = (step: TStep) => void;

type ScopeSetter<TScope extends string> = (scope: TScope) => void;

type RefsSetter = (refs: string[]) => void;

type ErrorSetter = (message: string) => void;

export const createScopeStepHandler =
  <TScope extends string, TStep extends string>(
    setScope: ScopeSetter<TScope>,
    setStep: StepSetter<TStep>,
    nextStep: TStep,
  ) =>
  (scope: TScope) => {
    setScope(scope);
    setStep(nextStep);
  };

export const createLoadedRefsStepHandler =
  <TStep extends string>(setRefs: RefsSetter, setStep: StepSetter<TStep>, nextStep: TStep) =>
  (loadedRefs: string[]) => {
    setRefs(loadedRefs);
    setStep(nextStep);
  };

export const createErrorStepHandler =
  <TStep extends string>(setError: ErrorSetter, setStep: StepSetter<TStep>, nextStep: TStep) =>
  (message: string) => {
    setError(message);
    setStep(nextStep);
  };
