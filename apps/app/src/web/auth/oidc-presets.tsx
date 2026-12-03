import { cssVars } from '@visor/shared/appearance/css-vars';
import type { OidcPresetId, OidcPublicMethod } from '@visor/shared/auth/oidc';
import { Button } from '@visor/ui/controls/controls';
import type { FC, ReactNode } from 'react';

type OidcPresetIconProps = {
  preset: OidcPresetId;
  size?: number;
};

const PRESET_MARKUP: Record<OidcPresetId, ReactNode> = {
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
  google: (
    <>
      <path
        d="M20.4 12.2c0-.65-.06-1.28-.17-1.88H12v3.55h4.71a4.03 4.03 0 0 1-1.75 2.64v2.19h2.83c1.66-1.53 2.61-3.78 2.61-6.5Z"
        fill="currentColor"
      />
      <path
        d="M12 20.75c2.36 0 4.35-.78 5.8-2.12l-2.83-2.19c-.78.53-1.79.84-2.97.84-2.28 0-4.22-1.54-4.91-3.61H4.17v2.26A8.75 8.75 0 0 0 12 20.75Z"
        fill="currentColor"
      />
      <path
        d="M7.09 13.67a5.26 5.26 0 0 1 0-3.34V8.07H4.17a8.75 8.75 0 0 0 0 7.86l2.92-2.26Z"
        fill="currentColor"
      />
      <path
        d="M12 6.72c1.29 0 2.44.44 3.35 1.31l2.51-2.51A8.4 8.4 0 0 0 12 3.25a8.75 8.75 0 0 0-7.83 4.82l2.92 2.26c.69-2.07 2.63-3.61 4.91-3.61Z"
        fill="currentColor"
      />
    </>
  ),
  github: (
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M12 2.75a9.25 9.25 0 0 0-2.92 18.03c.46.08.63-.2.63-.45v-1.6c-2.57.56-3.11-1.1-3.11-1.1-.42-1.06-1.02-1.35-1.02-1.35-.84-.57.06-.56.06-.56.92.07 1.41.95 1.41.95.82 1.41 2.16 1 2.69.77.08-.6.32-1 .58-1.23-2.05-.23-4.21-1.03-4.21-4.57 0-1.01.36-1.84.95-2.49-.1-.23-.41-1.18.09-2.45 0 0 .78-.25 2.55.95a8.9 8.9 0 0 1 4.64 0c1.77-1.2 2.55-.95 2.55-.95.5 1.27.19 2.22.09 2.45.59.65.95 1.48.95 2.49 0 3.55-2.16 4.34-4.22 4.56.33.29.63.86.63 1.73v2.56c0 .25.17.54.64.45A9.25 9.25 0 0 0 12 2.75Z"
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

export const OidcPresetIcon: FC<OidcPresetIconProps> = ({ preset, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
    {PRESET_MARKUP[preset]}
  </svg>
);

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
