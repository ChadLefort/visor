import { QueryClientProvider } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import {
  ClientOnly,
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
} from '@tanstack/react-router';
import { AUTH_ENDPOINTS } from '@visor/shared/auth/auth';
import { TOUCH_ICON } from '@visor/shared/navigation/web-shell';
import monoFont from '@visor/ui/assets/fonts/jetbrains-mono.woff2?url';
import textFont from '@visor/ui/assets/fonts/roboto.woff2?url';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { animateDetails } from '@visor/ui/controls/disclosure-motion';
import { useTabFocus } from '@visor/ui/controls/tab-focus';
import { TooltipInset } from '@visor/ui/controls/tooltip-inset';
import { MacHostContext } from '@visor/ui/responsive/mac-host';
import { themeScript } from '@visor/ui/themes/cache';
import { autoThemeCss } from '@visor/ui/themes/css';
import { Toasts } from '@visor/ui/toasts/Toasts';
import { lazy, Suspense, useEffect, useState } from 'react';

import { ExtensionReceiver } from '~/web/browser/extension/ExtensionReceiver';
import { CommandPalette } from '~/web/commands/CommandPalette';
import { useDesktopMenu } from '~/web/commands/useDesktopMenu';
import { ErrorReportsGate } from '~/web/error-reports/ErrorReportsGate';
import { InstanceFrame } from '~/web/instances/InstanceFrame';
import { InstanceLinks } from '~/web/instances/InstanceLinks';
import { useFrameInsets } from '~/web/instances/useFrameInsets';
import { useResume } from '~/web/instances/useResume';
import { KeymapSync } from '~/web/keys/KeymapSync';
import { NotificationListener } from '~/web/notifications/useNotificationNavigation';
import { WindowRouter } from '~/web/panes/window/WindowRouter';
import {
  PhoneHostContext,
  PhoneHostSearchSchema,
  useHostTheme,
  usePhoneHost,
} from '~/web/phone-host/phone-host';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { launchIntroScript } from '~/web/pwa/launch-intro';
import { LaunchIntro } from '~/web/pwa/LaunchIntro';
import { registerPwa } from '~/web/pwa/registration';
import { splashLinks, splashStyle } from '~/web/pwa/splash';
import { themeColorMeta, themeColorScript } from '~/web/pwa/theme-color';
import { DesktopHistory } from '~/web/router/DesktopHistory';
import { EditorSettingsSync } from '~/web/settings/editor/EditorSettingsSync';
import { PairingPrompt } from '~/web/settings/instances/PairingPrompt';
import { settingsPath } from '~/web/settings/paths';
import { ReleaseToast } from '~/web/settings/updates/ReleaseToast';
import { useDesktopBridge } from '~/web/shared/desktop-bridge';
import { useScrollActivity } from '~/web/shared/layout/useScrollActivity';
import { useToastInset } from '~/web/shared/layout/useToastInset';
import { useVisualViewport } from '~/web/shared/layout/useVisualViewport';
import { useDesktopFrame } from '~/web/shell/useDesktopFrame';
import { ThemeChoice } from '~/web/themes/apply';
import { AppKeys } from '~/web/vim/AppKeys';
import { PageDots } from '~/web/window-dots/PageDots';
import { useWindowLookSync } from '~/web/window-look/useWindowLook';
import '~/web/assets/styles/react-aria.css';
import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/ui/assets/styles/motion.css';
import '~/web/assets/styles/desktop-frame.css';
import '~/web/assets/styles/window-controls.css';
import '~/web/assets/styles/phone-host.css';
import '~/web/shared/layout/assets/scrollbars.css';

/**
 * For the page's head, before any module builds a schema: Zod's fast parsers compile with `new
 * Function`, which the page's policy refuses, so they stay off rather than trip it.
 */
const jitlessScript = 'globalThis.__zod_globalConfig = { jitless: true };';

// A production build drops the import along with the flag, so none of it ships.
const Devtools = import.meta.env.DEV
  ? lazy(() => import('~/web/devtools/Devtools').then((module) => ({ default: module.Devtools })))
  : undefined;

// End-to-end tests wait for this before they click: effects run once React has hydrated the page.
const markHydrated = () => {
  document.documentElement.dataset.hydrated = '';
};

const PageEffects = () => {
  useResume();
  useDesktopMenu();

  return null;
};

const RootPage = () => {
  useScrollActivity();
  useTabFocus();
  useVisualViewport();
  useToastInset();
  useFrameInsets();
  useEffect(registerPwa, []);
  useEffect(markHydrated, []);
  useEffect(animateDetails, []);
  useWindowLookSync();

  const tooltipInset = useDesktopFrame();
  const desktop = Boolean(useDesktopBridge());

  const { queryClient } = Route.useRouteContext();
  const search = Route.useSearch();
  const phone = usePhoneHost(search.phone === true);
  // oxlint-disable-next-line visor/comments -- moving around Code drops URL search params
  // Moving around the Code view drops the address's host flags too, so the first ones stay.
  const [mac] = useState(search.mac === true);
  const theme = useHostTheme(search.theme);

  return (
    <html lang="en" data-phone-host={phone ? '' : undefined} data-mac-host={mac ? '' : undefined}>
      <head>
        <HeadContent />
      </head>
      <body>
        <WindowRouter>
          <PageEffects />
          {!phone && !mac && <PageDots />}
          <LaunchIntro />
          <TooltipInset value={tooltipInset}>
            <QueryClientProvider client={queryClient}>
              <ExtensionReceiver />
              <ErrorReportsGate />
              <ContextMenuProvider desktop={desktop}>
                <MacHostContext value={mac}>
                  <DesktopHistory />
                  <InstanceLinks>
                    <PhoneHostContext value={phone}>
                      <ThemeChoice value={theme}>
                        <Outlet />
                      </ThemeChoice>
                    </PhoneHostContext>
                  </InstanceLinks>
                  <KeymapSync />
                  <EditorSettingsSync />
                  <CommandPalette />
                  <AppKeys />
                  <InstanceFrame />
                  <NotificationListener />
                  <PairingPrompt />
                  {!phone && !mac && <ReleaseToast />}
                  <Toasts />
                </MacHostContext>
                {Devtools && (
                  <ClientOnly>
                    <Suspense>
                      <Devtools />
                    </Suspense>
                  </ClientOnly>
                )}
              </ContextMenuProvider>
            </QueryClientProvider>
          </TooltipInset>
        </WindowRouter>
        <Scripts />
      </body>
    </html>
  );
};

const Root = () => (
  <PreferencesProvider>
    <RootPage />
  </PreferencesProvider>
);

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  validateSearch: PhoneHostSearchSchema,
  head: () => ({
    meta: [
      // oxlint-disable-next-line unicorn/text-encoding-identifier-case -- HTML requires the charset to read utf-8.
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { title: 'Visor' },
      themeColorMeta,
      // The web view starts dark, like the launch image, before the theme's stylesheet arrives.
      { name: 'color-scheme', content: 'dark' },
      { name: 'mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-title', content: 'Visor' },
      { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
    ],
    links: [
      ...[textFont, monoFont].map((href) => ({
        rel: 'preload',
        href,
        as: 'font',
        type: 'font/woff2',
        crossOrigin: 'anonymous' as const,
      })),
      // The app checks the session and then the settings before it draws anything. Asking for both
      // while its scripts load saves waiting for one, then the other.
      ...[AUTH_ENDPOINTS.session, settingsPath].map((href) => ({
        rel: 'preload',
        href,
        as: 'fetch',
        crossOrigin: 'anonymous' as const,
      })),
      { rel: 'icon', type: 'image/svg+xml', href: '/pwa/favicon.svg' },
      { rel: 'manifest', href: '/manifest.webmanifest', crossOrigin: 'use-credentials' },
      { rel: 'apple-touch-icon', sizes: '180x180', href: TOUCH_ICON },
      ...splashLinks,
    ],
    styles: [{ children: splashStyle }],
    scripts: [
      { children: jitlessScript },
      { children: themeScript(autoThemeCss) },
      { children: themeColorScript },
      { children: launchIntroScript },
    ],
  }),
  component: Root,
});
