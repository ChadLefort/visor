import { AuthenticationMetadataSchema, SessionSchema } from '@visor/shared/auth';
import { OkSchema } from '@visor/shared/responses';
import { post, request } from '@visor/ui/api';

export const signIn = async (username: string, password: string) => {
  await post('/api/auth/sign-in/username', OkSchema, { username, password });

  return request('/api/session', SessionSchema);
};

export const signOut = () => post('/api/auth/sign-out', OkSchema);

export const getAuthenticationMetadata = () =>
  request('/api/auth/metadata', AuthenticationMetadataSchema);

export const setOwnerPassword = (password: string) =>
  post('/api/auth/password', OkSchema, { password });

export const requestPasswordChange = (currentPassword: string, newPassword: string) =>
  post('/api/auth/password/change', OkSchema, { currentPassword, newPassword });

export const revokeLocalTrust = () => post('/api/auth/local-trust/revoke', OkSchema);
