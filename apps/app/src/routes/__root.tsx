import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ClientOnly,
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
} from '@tanstack/react-router';
import { LAUNCH_BACKGROUND } from '@visor/brand/palette';
import { TOUCH_ICON } from '@visor/shared/web-shell';
import { jitlessScript } from '@visor/ui/api';
import monoFont from '@visor/ui/assets/fonts/jetbrains-mono.woff2?url';
import textFont from '@visor/ui/assets/fonts/roboto.woff2?url';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { animateDetails } from '@visor/ui/disclosure-motion';
import { useTabFocus } from '@visor/ui/tab-focus';
import { themeScript } from '@visor/ui/themes/cache';
import { Toasts } from '@visor/ui/Toasts';
import { TooltipInset } from '@visor/ui/tooltip-inset';
import { lazy, Suspense, useEffect } from 'react';

import { ExtensionReceiver } from '@/web/browser/extension/ExtensionReceiver';
import { CommandPalette } from '@/web/commands/CommandPalette';
import { PhoneHostContext, PhoneHostSearchSchema, usePhoneHost } from '@/web/commands/phone-host';
import { useDesktopFrame, useDesktopMenu } from '@/web/commands/useDesktopMenu';
import { BulkActions } from '@/web/conversation-actions/BulkActions';
import { InstanceFrame } from '@/web/instances/InstanceFrame';
import { InstanceLinks } from '@/web/instances/InstanceLinks';
import { useFrameInsets } from '@/web/instances/useFrameInsets';
import { useResume } from '@/web/instances/useResume';
import { KeymapSync } from '@/web/keys/KeymapSync';
import { NotificationListener } from '@/web/notifications/useNotificationNavigation';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import { launchIntroScript } from '@/web/pwa/launch-intro';
import { LaunchIntro } from '@/web/pwa/LaunchIntro';
import { registerPwa } from '@/web/pwa/registration';
import { splashLinks, splashStyle } from '@/web/pwa/splash';
import { DesktopHistory } from '@/web/router/DesktopHistory';
import { PairingPrompt } from '@/web/settings/instances/PairingPrompt';
import { useDesktopBridge } from '@/web/shared/desktop-bridge';
import { useScrollActivity } from '@/web/shared/layout/useScrollActivity';
import { useToastInset } from '@/web/shared/layout/useToastInset';
import { useVisualViewport } from '@/web/shared/layout/useVisualViewport';
import { AppKeys } from '@/web/vim/LeaderKeys';
import { useWindowLookSync } from '@/web/window-look/useWindowLook';
import '@/web/assets/styles/react-aria.css';
import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/ui/assets/styles/motion.css';
import '@/web/assets/styles/desktop-frame.css';
import '@/web/assets/styles/phone-host.css';
import '@/web/shared/layout/assets/scrollbars.css';

// A production build drops the import along with the flag, so none of it ships.
const Devtools = import.meta.env.DEV
  ? lazy(() => import('@/web/devtools/Devtools').then((module) => ({ default: module.Devtools })))
  : undefined;

// Its chunk loads after the page does, and fetches the SDK only once the server says reports are on.
const ErrorReports = lazy(() =>
  import('@/web/error-reports/ErrorReports').then((module) => ({ default: module.ErrorReports })),
);

// End-to-end tests wait for this before they click: effects run once React has hydrated the page.
const markHydrated = () => {
  document.documentElement.dataset.hydrated = '';
};

const RootPage = () => {
  useScrollActivity();
  useTabFocus();
  useVisualViewport();
  useToastInset();
  useFrameInsets();
  useResume();
  useEffect(registerPwa, []);
  useEffect(markHydrated, []);
  useEffect(animateDetails, []);
  useDesktopMenu();
  useWindowLookSync();

  const tooltipInset = useDesktopFrame();
  const desktop = Boolean(useDesktopBridge());

  const { queryClient } = Route.useRouteContext();
  const phone = usePhoneHost(Route.useSearch().phone === true);

  return (
    <html lang="en" data-phone-host={phone ? '' : undefined}>
      <head>
        <HeadContent />
      </head>
      <body>
        <LaunchIntro />
        <TooltipInset value={tooltipInset}>
          <QueryClientProvider client={queryClient}>
            <ExtensionReceiver />
            <ClientOnly>
              <Suspense>
                <ErrorReports />
              </Suspense>
            </ClientOnly>
            <ContextMenuProvider desktop={desktop}>
              {/* At the root so Settings, outside the workspace, walks history the same way. */}
              <DesktopHistory />
              <InstanceLinks>
                <BulkActions>
                  <PhoneHostContext value={phone}>
                    <Outlet />
                  </PhoneHostContext>
                </BulkActions>
              </InstanceLinks>
              <KeymapSync />
              <CommandPalette />
              <AppKeys />
              <InstanceFrame />
              <NotificationListener />
              <PairingPrompt />
              <Toasts />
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
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' },
      { title: 'Visor' },
      { name: 'theme-color', content: LAUNCH_BACKGROUND },
      // The web view starts dark, like the launch image, before the theme's stylesheet arrives.
      { name: 'color-scheme', content: 'dark' },
      { name: 'apple-mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-title', content: 'Visor' },
      { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
    ],
    links: [
      // The web fonts load with the page rather than once the styles ask for them, so text draws
      // in them from the first paint instead of reflowing a moment later when they swap in.
      ...[textFont, monoFont].map((href) => ({
        rel: 'preload',
        href,
        as: 'font',
        type: 'font/woff2',
        crossOrigin: 'anonymous' as const,
      })),
      // The app checks the session and then the settings before it draws anything. Asking for both
      // while its scripts load saves waiting for one, then the other.
      ...['/api/session', '/api/settings'].map((href) => ({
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
      { children: themeScript },
      { children: launchIntroScript },
    ],
  }),
  component: Root,
});
