type PublicKeyCredentialDescriptorJson = {
  id: string;
  type: PublicKeyCredentialType;
  transports?: AuthenticatorTransport[];
};

const base64UrlToBuffer = (value: string): ArrayBuffer => {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const padding = padded.length % 4 === 0 ? '' : '='.repeat(4 - (padded.length % 4));
  const binary = atob(`${padded}${padding}`);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);

  return bytes.buffer;
};

const bufferToBase64Url = (value: ArrayBuffer | ArrayBufferView): string => {
  const bytes =
    value instanceof ArrayBuffer
      ? new Uint8Array(value)
      : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);

  let binary = '';

  for (const byte of bytes) binary += String.fromCharCode(byte);

  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const toDescriptors = (items: unknown): PublicKeyCredentialDescriptor[] | undefined => {
  if (!Array.isArray(items)) return undefined;

  return items.map((item) => {
    const descriptor = item as PublicKeyCredentialDescriptorJson;

    return {
      ...descriptor,
      id: base64UrlToBuffer(descriptor.id),
    };
  });
};

const mapWebAuthnError = (error: unknown): Error => {
  if (error instanceof DOMException && error.name === 'NotAllowedError') {
    return new Error('Passkey prompt was cancelled or timed out.');
  }

  if (error instanceof DOMException && error.name === 'InvalidStateError') {
    return new Error('This passkey is already registered on this device.');
  }

  return error instanceof Error ? error : new Error('Passkey authentication failed.');
};

const optionalField = <K extends string, V>(key: K, value: V | null | undefined) =>
  value === null || value === undefined ? {} : { [key]: value };

/** Starts a browser WebAuthn registration ceremony from server JSON options. */
export const createPasskey = async (optionsJson: Record<string, unknown>) => {
  if (typeof navigator === 'undefined' || !navigator.credentials?.create) {
    throw new Error('Passkeys are not supported in this browser.');
  }

  const user = optionsJson.user as Record<string, unknown>;

  const publicKey: PublicKeyCredentialCreationOptions = {
    ...(optionsJson as unknown as PublicKeyCredentialCreationOptions),
    challenge: base64UrlToBuffer(String(optionsJson.challenge)),
    user: {
      ...(user as unknown as PublicKeyCredentialUserEntity),
      id: base64UrlToBuffer(String(user.id)),
    },
    ...(optionsJson.excludeCredentials
      ? { excludeCredentials: toDescriptors(optionsJson.excludeCredentials) }
      : {}),
  };

  let created: Credential | null;

  try {
    created = await navigator.credentials.create({ publicKey });
  } catch (error) {
    throw mapWebAuthnError(error);
  }

  if (!created || created.type !== 'public-key') {
    throw new Error('No passkey credential was returned.');
  }

  const credential = created as PublicKeyCredential;
  const response = credential.response as AuthenticatorAttestationResponse;

  return {
    id: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    type: credential.type,
    ...optionalField('authenticatorAttachment', credential.authenticatorAttachment),
    clientExtensionResults: credential.getClientExtensionResults?.() ?? {},
    response: {
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
      attestationObject: bufferToBase64Url(response.attestationObject),
      ...optionalField(
        'transports',
        typeof response.getTransports === 'function' ? response.getTransports() : undefined,
      ),
      ...optionalField(
        'publicKeyAlgorithm',
        typeof response.getPublicKeyAlgorithm === 'function'
          ? response.getPublicKeyAlgorithm()
          : undefined,
      ),
      ...optionalField(
        'publicKey',
        typeof response.getPublicKey === 'function' && response.getPublicKey()
          ? bufferToBase64Url(response.getPublicKey()!)
          : undefined,
      ),
      ...optionalField(
        'authenticatorData',
        typeof response.getAuthenticatorData === 'function' && response.getAuthenticatorData()
          ? bufferToBase64Url(response.getAuthenticatorData()!)
          : undefined,
      ),
    },
  };
};

/** Starts a browser WebAuthn sign-in ceremony from server JSON options. */
export const authenticatePasskey = async (optionsJson: Record<string, unknown>) => {
  if (typeof navigator === 'undefined' || !navigator.credentials?.get) {
    throw new Error('Passkeys are not supported in this browser.');
  }

  const publicKey: PublicKeyCredentialRequestOptions = {
    ...(optionsJson as unknown as PublicKeyCredentialRequestOptions),
    challenge: base64UrlToBuffer(String(optionsJson.challenge)),
    ...(optionsJson.allowCredentials
      ? { allowCredentials: toDescriptors(optionsJson.allowCredentials) }
      : {}),
  };

  let assertion: Credential | null;

  try {
    assertion = await navigator.credentials.get({ publicKey });
  } catch (error) {
    throw mapWebAuthnError(error);
  }

  if (!assertion || assertion.type !== 'public-key') {
    throw new Error('No passkey credential was selected.');
  }

  const credential = assertion as PublicKeyCredential;
  const response = credential.response as AuthenticatorAssertionResponse;

  return {
    id: credential.id,
    rawId: bufferToBase64Url(credential.rawId),
    type: credential.type,
    ...optionalField('authenticatorAttachment', credential.authenticatorAttachment),
    clientExtensionResults: credential.getClientExtensionResults?.() ?? {},
    response: {
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
      authenticatorData: bufferToBase64Url(response.authenticatorData),
      signature: bufferToBase64Url(response.signature),
      ...(response.userHandle ? { userHandle: bufferToBase64Url(response.userHandle) } : {}),
    },
  };
};
