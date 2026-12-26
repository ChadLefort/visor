import react from '@astrojs/react';
import starlight from '@astrojs/starlight';
import { SITE_ORIGIN } from '@visor/shared/site';
import { defineConfig } from 'astro/config';

import { CODE_FRAME_STYLES, codeThemes, codeThemeSelector } from './src/docs/code-themes';
import { paintedIslands } from './src/islands/integration';

export default defineConfig({
  site: SITE_ORIGIN,
  trailingSlash: 'always',
  output: 'static',
  server: { port: 3180 },
  devToolbar: { enabled: false },
  build: { inlineStylesheets: 'always' },
  image: { layout: 'constrained' },
  redirects: { '/docs/connect/frame': '/docs/frame/overview/' },
  integrations: [
    paintedIslands,
    react({ compiler: { target: '19', reportDiagnostics: true } }),
    starlight({
      title: 'Visor docs',
      description:
        'Install Visor, connect your models and tools, and work with your agents side by side.',
      favicon: '/favicon.svg',
      disable404Route: true,
      customCss: ['./src/docs/docs.css'],
      components: {
        Head: './src/docs/Head.astro',
        Hero: './src/docs/Hero.astro',
        MarkdownContent: './src/docs/MarkdownContent.astro',
        PageTitle: './src/docs/PageTitle.astro',
        SiteTitle: './src/docs/SiteTitle.astro',
        SocialIcons: './src/docs/SocialIcons.astro',
        ThemeProvider: './src/docs/ThemeProvider.astro',
        ThemeSelect: './src/theme/SiteThemePicker.astro',
      },
      expressiveCode: {
        themes: await codeThemes(),
        themeCssSelector: codeThemeSelector,
        useDarkModeMediaQuery: false,
        // AA, with room for rounding: a token too faint on its panel is nudged until it reads.
        minSyntaxHighlightingColorContrast: 4.55,
        styleOverrides: CODE_FRAME_STYLES,
      },
      lastUpdated: false,
      sidebar: [
        {
          label: 'Getting started',
          items: [
            'docs/getting-started/introduction',
            'docs/getting-started/how-visor-works',
            'docs/getting-started/how-i-use-visor',
            'docs/getting-started/first-chat',
          ],
        },
        {
          label: 'Install',
          items: [
            'docs/install/macos',
            'docs/install/linux',
            'docs/install/windows',
            'docs/install/terminal',
            'docs/install/from-source',
            'docs/install/first-launch',
            'docs/install/signing-in',
            'docs/install/data',
          ],
        },
        {
          label: 'Integrations',
          items: [
            'docs/connect/tokens',
            'docs/connect/models',
            'docs/connect/github',
            'docs/connect/jira',
            'docs/connect/google',
            'docs/connect/home-assistant',
            'docs/connect/immich',
            'docs/connect/beszel',
            'docs/connect/discord',
            'docs/connect/browser-extension',
            'docs/connect/voice',
            'docs/connect/simulators',
            'docs/connect/more-connectors',
          ],
        },
        {
          label: 'Wall frame',
          items: [
            'docs/frame/overview',
            'docs/frame/photos',
            'docs/frame/quick-controls',
            'docs/frame/screens',
            'docs/frame/today',
            'docs/frame/home',
            'docs/frame/cameras',
            'docs/frame/voice',
            'docs/frame/servers',
            'docs/frame/night',
          ],
        },
        {
          label: 'Using Visor',
          items: [
            'docs/using/projects-and-worktrees',
            'docs/using/conversations',
            'docs/using/panes',
            'docs/using/sidebar-and-needs-you',
            'docs/using/orchestration',
            'docs/using/github-and-jira',
            'docs/using/code',
            'docs/using/code-editing',
            'docs/using/code-intelligence',
            'docs/using/code-review',
            'docs/using/git',
            'docs/using/planning',
            'docs/using/bot',
            'docs/using/memory',
            'docs/using/agent-tools',
            'docs/using/subagents',
            'docs/using/councils',
            'docs/using/browser-extension',
            'docs/using/devices',
            'docs/using/iphone',
            'docs/using/browser-on-iphone',
            'docs/using/voice',
            'docs/using/vms',
          ],
        },
        {
          label: 'Settings and machines',
          items: [
            'docs/settings/settings',
            'docs/settings/desktop',
            'docs/settings/machines',
            'docs/settings/instances',
            'docs/settings/cli',
          ],
        },
        'docs/troubleshooting',
      ],
    }),
  ],
});
