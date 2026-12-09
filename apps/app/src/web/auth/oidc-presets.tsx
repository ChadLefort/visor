import { cssVars } from '@visor/shared/appearance/css-vars';
import type { OidcPresetId, OidcPublicMethod } from '@visor/shared/auth/oidc';
import { GithubIcon, GoogleIcon } from '@visor/ui/marks/BrandIcons';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';

type OidcPresetIconProps = {
  preset: OidcPresetId;
  size?: number;
};

const PRESET_MARKUP: Record<Exclude<OidcPresetId, 'github' | 'google'>, ReactNode> = {
  authentik: (
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M12 2.5 3.5 7.4v9.2L12 21.5l8.5-4.9V7.4L12 2.5Zm0 4.1 4.6 8.4h-2.5l-1-2h-2.2l-1 2H7.4L12 6.6Zm0 3.7-.7 1.4h1.4l-.7-1.4Z"
      fill="currentColor"
    />
  ),
  authelia: (
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M12 2.5 4.5 5.8v5.5c0 4.9 3.2 8.7 7.5 10.2 4.3-1.5 7.5-5.3 7.5-10.2V5.8L12 2.5Zm0 4.6 3.8 8.4h-2.1l-.8-1.9h-1.8l-.8 1.9H8.2L12 7.1Zm0 3.2-.6 1.5h1.2l-.6-1.5Z"
      fill="currentColor"
    />
  ),
  'pocket-id': (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="4" stroke="currentColor" strokeWidth="2" />
      <circle cx="9.5" cy="12" r="2.25" fill="currentColor" />
      <path d="M14 10h3.5M14 14h3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </>
  ),
  keycloak: (
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M12 2.5 4 7v10l8 4.5 8-4.5V7l-8-4.5Zm-1.2 5.4a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6Zm4.2 1.8h2.2v2h-1.1v1.4h-1.1V9.7Z"
      fill="currentColor"
    />
  ),
  zitadel: <path d="M4.5 5.5h15L9.5 16h10v2.5h-15l10-10.5h-10V5.5Z" fill="currentColor" />,
  okta: (
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Zm0 4.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"
      fill="currentColor"
    />
  ),
  microsoft: (
    <>
      <rect x="3.5" y="3.5" width="7.75" height="7.75" fill="currentColor" />
      <rect x="12.75" y="3.5" width="7.75" height="7.75" fill="currentColor" />
      <rect x="3.5" y="12.75" width="7.75" height="7.75" fill="currentColor" />
      <rect x="12.75" y="12.75" width="7.75" height="7.75" fill="currentColor" />
    </>
  ),
  custom: (
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M12 3a9 9 0 1 0 9 9 9 9 0 0 0-9-9Zm0 3a3 3 0 0 1 2.83 4H12v2h3v2h-2v2h-2v-4.17A3 3 0 0 1 12 6Z"
      fill="currentColor"
    />
  ),
};

export const OidcPresetIcon: FC<OidcPresetIconProps> = ({ preset, size = 18 }) => {
  if (preset === 'github') return <GithubIcon size={size} />;

  if (preset === 'google') return <GoogleIcon size={size} />;

  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      {PRESET_MARKUP[preset]}
    </svg>
  );
};

type OidcButtonProps = {
  method: OidcPublicMethod;
  pending?: boolean;
  disabled?: boolean;
  onPress: () => void;
};

export const OidcButton: FC<OidcButtonProps> = ({
  method,
  pending = false,
  disabled = false,
  onPress,
}) => (
  <Button
    className="button login-oidc-button"
    style={cssVars({ '--oidc-bg': method.color, '--oidc-ink': method.ink })}
    isDisabled={disabled || pending}
    onPress={onPress}
  >
    <OidcPresetIcon preset={method.preset} size={18} />
    {pending ? `Continuing with ${method.displayName}...` : `Sign in with ${method.displayName}`}
  </Button>
);
