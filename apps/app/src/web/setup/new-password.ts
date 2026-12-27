import { useForm, useSelector } from '@tanstack/react-form';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { newPasswordProblem, PASSWORD_MISMATCH } from '@visor/shared/auth/owner-password';
import { draftForm, resetDraft } from '@visor/ui/forms/form';
import { toast } from '@visor/ui/toasts/toast';

import { setOwnerPassword } from '~/web/auth/auth-client';

export const AUTHENTICATION_KEY = ['authentication', 'setup'] as const;

type PasswordDraft = { password: string; confirm: string };

const passwordProblem = ({ password, confirm }: PasswordDraft) =>
  newPasswordProblem(password) ?? (password === confirm ? undefined : PASSWORD_MISMATCH);

export const useNewPassword = () => {
  const client = useQueryClient();

  const save = useMutation({
    mutationFn: setOwnerPassword,
    onSuccess: () => client.invalidateQueries({ queryKey: AUTHENTICATION_KEY }),
  });

  const form = useForm({
    ...draftForm<PasswordDraft>({ password: '', confirm: '' }, passwordProblem),
    onSubmit: async ({ value, formApi }) => {
      await save.mutateAsync(value.password);
      resetDraft(formApi);
    },
  });

  const canSubmit = useSelector(form.store, (state) => state.canSubmit);
  const pending = useSelector(form.store, (state) => state.isSubmitting);

  const mismatch = useSelector(
    form.store,
    ({ values }) => Boolean(values.confirm) && values.password !== values.confirm,
  );

  const settle = async () => {
    const { password, confirm } = form.state.values;

    if (!password && !confirm) return true;

    const refuse = (error: unknown) => {
      toast.error("Your password isn't set", { error });

      return false;
    };

    const problem = passwordProblem({ password, confirm });

    if (problem) return refuse(new Error(problem));

    return form.handleSubmit().then(() => true, refuse);
  };

  return { form, error: save.error, canSubmit, pending, mismatch, settle };
};

export type NewPassword = ReturnType<typeof useNewPassword>;
